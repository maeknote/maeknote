// Build first, then exercise the real app's approval IPC across process restarts.
// All files live in an isolated temporary profile; no external browser is opened.
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import electron from 'electron'

const directory = await realpath(await mkdtemp(join(tmpdir(), 'maek-grants-app-')))
const profile = join(directory, 'profile')
const workspace = join(directory, 'workspace')
await mkdir(profile)
await mkdir(join(workspace, '.maek'), { recursive: true })
await writeFile(join(workspace, 'index.html'), '<h1>Approval fixture</h1>')
await writeFile(join(workspace, 'data.json'), '{"value":1}')
await writeFile(join(workspace, 'note.md'), '---\nstatus: active\n---\nNote')
const legacy = JSON.stringify({
  version: 1,
  pages: { 'index.html': { grantedAt: 1 } },
  reads: { 'index.html': { grantedAt: 1 } }
})
await writeFile(join(workspace, '.maek/custom-page-grants.json'), legacy)
const configFile = join(profile, 'maeknote-app-config.json')
await writeFile(
  configFile,
  JSON.stringify({
    hasCompletedInitialWorkspaceSetup: true,
    hasSeenOnboarding: true,
    lastWorkspacePath: null,
    workspaceFolders: [],
    maekWorkspaces: []
  })
)
const mainFile = resolve('out/main/index.js')
const harness = String.raw`
const {app,BrowserWindow,shell,session,dialog}=require('electron')
const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict')
const phase=process.env.MAEK_GRANTS_TEST_PHASE
const profile=path.join(__dirname,'profile');const root=path.join(__dirname,'workspace')
app.setPath('userData',profile)
fs.mkdirSync(path.join(__dirname,'logs'),{recursive:true});app.setPath('logs',path.join(__dirname,'logs'))
process.on('uncaughtException',error=>{console.error(error);app.exit(1)})
setTimeout(()=>{console.error('App approval test timed out');app.exit(124)},20000)
BrowserWindow.prototype.show=function(){}
shell.openExternal=async()=>{}
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[root]})
require(process.env.MAEK_GRANTS_TEST_MAIN)
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function until(check,label){for(let i=0;i<160;i++){if(await check())return;await pause(25)}throw Error('Timeout: '+label)}
app.whenReady().then(async()=>{
 try{
  app.dock?.hide()
  await until(()=>BrowserWindow.getAllWindows().some(win=>win.webContents.getURL().startsWith('maek-app:')),'window')
  const win=BrowserWindow.getAllWindows().find(win=>win.webContents.getURL().startsWith('maek-app:'));win.hide()
  const run=code=>win.webContents.executeJavaScript(code)
  await until(async()=>{try{return await run('!!window.api && !!document.querySelector(\'[aria-label="Open settings"]\')')}catch{return false}},'renderer')
  await pause(150)
  if(phase==='approve')await run('window.api.pickDirectory({title:"Select test workspace"})')
  await run('window.api.setWindowWorkspaceContext({workspacePath:'+JSON.stringify(root)+'})')
  await run('window.__grantPrompts=[];window.api.onCustomPagePermission(event=>{if(event.status==="pending")window.__grantPrompts.push(event)});undefined')
  const result=await run('window.api.openBrowserPage('+JSON.stringify(path.join(root,'index.html'))+')')
  assert.equal(result.success,true,result.error)
  const page=result.page
  const embedded=await run('window.api.readPreviewSource('+JSON.stringify(path.join(root,'index.html'))+')')
  assert.equal(embedded.success,true,embedded.error)
  const restored=phase==='restore'
  assert.equal(page.granted,restored)
  assert.equal(embedded.htmlPage.granted,restored)
  const api=new URL('./_api/',page.pageUrl)
  const doc=new URL('files/data.json',api)
  const health=await fetch(new URL('health',api)).then(r=>r.json())
  assert.equal(health.readGranted,restored)
  async function answer(kind,allow){
   await until(async()=>await run('window.__grantPrompts.length>0'),'permission IPC')
   const prompt=await run('window.__grantPrompts.shift()');assert.equal(prompt.kind,kind)
   const result=await run('window.api.customPageDecide('+JSON.stringify(prompt.requestId)+','+allow+')')
   assert.equal(result.success,true,result.error)
  }
  const current=await fetch(doc)
  const saving=fetch(doc,{method:'PUT',headers:{origin:new URL(page.pageUrl).origin,'content-type':'application/json'},body:JSON.stringify({baseVersion:current.headers.get('etag'),content:{value:phase==='approve'?2:3}})})
  if(!restored)await answer('save',phase==='approve')
  assert.equal((await saving).status,phase==='revoked'?403:200)
  const querying=fetch(new URL('query',api),{method:'POST',headers:{origin:new URL(page.pageUrl).origin,'content-type':'application/json'},body:'{}'})
  if(!restored)await answer('read',phase==='approve')
  assert.equal((await querying).status,phase==='revoked'?403:200)
  assert.equal(await run('window.__grantPrompts.length'),0)
  const embeddedHealth=await session.defaultSession.fetch(new URL('./_api/health',embedded.htmlPage.pageUrl).href).then(r=>r.json())
  assert.equal(embeddedHealth.granted,phase!=='revoked')
  assert.equal(embeddedHealth.readGranted,phase!=='revoked')
  const records=fs.readdirSync(path.join(profile,'.maek/custom-page-grants')).filter(name=>name.endsWith('.json'))
  assert.equal(records.length,1)
  const record=JSON.parse(fs.readFileSync(path.join(profile,'.maek/custom-page-grants',records[0]),'utf8'))
  assert.equal(record.root,root)
  assert.equal(Object.hasOwn(record.pages,'index.html'),phase!=='revoked')
  assert.equal(Object.hasOwn(record.reads,'index.html'),phase!=='revoked')
  if(phase==='restore'){
   const locked=await run('window.api.customPageSetGrant('+JSON.stringify(embedded.htmlPage.mountId)+',false)')
   assert.equal(locked.success,true,locked.error)
  }
  console.log('PASS '+phase+': real app permission IPC, disk record and both transport states')
  app.exit(0)
 }catch(error){console.error(error);app.exit(1)}
})
`
await writeFile(join(directory, 'main.cjs'), harness)
try {
  for (const phase of ['approve', 'restore', 'revoked']) {
    const config = JSON.parse(await readFile(configFile, 'utf8'))
    await writeFile(configFile, JSON.stringify({ ...config, lastWorkspacePath: null }))
    const env = { ...process.env, MAEK_GRANTS_TEST_PHASE: phase, MAEK_GRANTS_TEST_MAIN: mainFile }
    delete env.ELECTRON_RUN_AS_NODE
    const child = spawn(electron, [join(directory, 'main.cjs')], {
      env,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let output = ''
    child.stdout.on('data', (value) => {
      output += value
    })
    child.stderr.on('data', (value) => {
      output += value
    })
    const watchdog = setTimeout(() => child.kill('SIGKILL'), 25000)
    const result = await new Promise((resolveExit, reject) => {
      child.once('error', reject)
      child.once('exit', (code, signal) => resolveExit({ code, signal }))
    }).finally(() => clearTimeout(watchdog))
    await writeFile(join(directory, `${phase}.log`), output)
    assert.equal(result.code, 0, `${phase} (${result.signal ?? 'exit'}): ${output}`)
    console.log(output.trim())
    assert.equal(await readFile(join(workspace, '.maek/custom-page-grants.json'), 'utf8'), legacy)
  }
} finally {
  console.log(`Evidence: ${directory}`)
}
