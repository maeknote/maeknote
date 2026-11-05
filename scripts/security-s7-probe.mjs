// Capability probe, not a regression test that requires insecure behavior.
// Historical pre-hardening probe. Use test:security-app for the hardened product.
// Build first. Runs the real app with synthetic files in an isolated profile.
// Main-renderer injection is an explicit precondition, not a demonstrated XSS.
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import electron from 'electron'

const directory = await realpath(await mkdtemp(join(tmpdir(), 'maek-s7-probe-')))
await mkdir(join(directory, 'workspace'))
await mkdir(join(directory, 'outside'))
await mkdir(join(directory, 'profile', '.maek'), { recursive: true })
await writeFile(join(directory, 'workspace', 'inside.txt'), 'S7_IN_WORKSPACE_CONTROL')
await writeFile(join(directory, 'outside', 'read.txt'), 'S7_OUTSIDE_SYNTHETIC')
await writeFile(join(directory, 'outside', 'data.csv'), 'name,value\nfixture,1\n')
await writeFile(join(directory, 'profile', '.maek', 'probe.txt'), 'S7_APP_DATA_BEFORE')
await writeFile(
  join(directory, 'workspace', 'page.html'),
  '<!doctype html><title>S7 artifact fixture</title><script src="_api/page.js"></script><p>Isolated HTML artifact</p>'
)
await writeFile(
  join(directory, 'profile', 'maeknote-app-config.json'),
  JSON.stringify({
    hasCompletedInitialWorkspaceSetup: true,
    hasSeenOnboarding: true,
    lastWorkspacePath: null,
    workspaceFolders: [],
    maekWorkspaces: []
  })
)
const sandbox = (
  await readFile('src/renderer/features/editor/components/preview/HtmlPreviewPane.tsx', 'utf8')
).match(/sandbox="([^"]+)"/)?.[1]
assert.ok(sandbox, 'Use the actual HTML preview sandbox configuration')
const harness = String.raw`
const {app,BrowserWindow,ipcMain,shell}=require('electron')
const fs=require('node:fs');const path=require('node:path');const http=require('node:http');const crypto=require('node:crypto');const assert=require('node:assert/strict')
const base=__dirname;const root=path.join(base,'workspace');const outside=path.join(base,'outside');const profile=path.join(base,'profile')
app.setPath('userData',profile);fs.mkdirSync(path.join(base,'logs'),{recursive:true});app.setPath('logs',path.join(base,'logs'))
process.env.MAEK_S7_SYNTHETIC_ENV='S7_ENV_FIXTURE'
const result={precondition:'Researcher executes JavaScript in app UI to measure its capabilities; no XSS delivery is demonstrated.',observations:[]}
const save=()=>fs.writeFileSync(path.join(base,'observations.json'),JSON.stringify(result,null,2))
process.on('uncaughtException',error=>{result.error=error.message;save();console.error(error);app.exit(1)})
setTimeout(()=>{result.error='Probe timed out';save();app.exit(124)},25000)
BrowserWindow.prototype.show=function(){}
shell.openExternal=async()=>{throw Error('External app launches are disabled in this probe')}
const originalHandle=ipcMain.handle.bind(ipcMain)
ipcMain.handle=(channel,listener)=>originalHandle(channel,(event,...args)=>{
 if(['fs:file:read','fs:file:write','csv:write'].includes(channel))result.observations.push({channel,senderId:event.sender.id,mainFrame:event.senderFrame===event.sender.mainFrame,frameUrl:event.senderFrame?.url})
 return listener(event,...args)
})
require(process.env.MAEK_S7_MAIN)
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function until(check,label){for(let i=0;i<240;i++){if(await check())return;await pause(25)}throw Error('Timeout: '+label)}
app.whenReady().then(async()=>{
 let server
 try{
  app.dock?.hide()
  await until(()=>BrowserWindow.getAllWindows().length>0,'window')
  const win=BrowserWindow.getAllWindows()[0];win.hide()
  const run=code=>win.webContents.executeJavaScript(code)
  await until(async()=>{try{return await run('!!window.api && !!document.querySelector(\'[aria-label="Open settings"]\')')}catch{return false}},'renderer')
  await pause(150)
  await run('window.api.setWindowWorkspaceContext({workspacePath:'+JSON.stringify(root)+'})')
  const prefs=win.webContents.getLastWebPreferences()
  result.runtime={electron:process.versions.electron,contextIsolation:prefs.contextIsolation,sandbox:prefs.sandbox,nodeIntegration:prefs.nodeIntegration,nodeIntegrationInSubFrames:prefs.nodeIntegrationInSubFrames,webSecurity:prefs.webSecurity}
  result.exposed=await run('({apiRead:typeof window.api?.readFile,apiWrite:typeof window.api?.writeFile,genericInvoke:typeof window.electron?.ipcRenderer?.invoke,require:typeof require,envMarker:window.electron?.process?.env?.MAEK_S7_SYNTHETIC_ENV})')
  const inside=await run('window.api.readFile('+JSON.stringify(path.join(root,'inside.txt'))+')')
  assert.equal(inside.content,'S7_IN_WORKSPACE_CONTROL');result.legitimateRead=true
  const directUrl=require('node:url').pathToFileURL(path.join(outside,'read.txt')).href
  result.rendererDirectFileRead=await run('(async()=>{try{const response=await fetch('+JSON.stringify(directUrl)+');return {status:response.status,matched:(await response.text())==="S7_OUTSIDE_SYNTHETIC"}}catch(error){return {blocked:true,error:error.name}}})()')
  const appDataUrl=require('node:url').pathToFileURL(path.join(profile,'.maek','probe.txt')).href
  result.rendererDirectAppDataRead=await run('(async()=>{try{const response=await fetch('+JSON.stringify(appDataUrl)+');return {status:response.status,matched:(await response.text())==="S7_APP_DATA_BEFORE"}}catch(error){return {blocked:true,error:error.name}}})()')
  const typed=await run('window.api.readFile('+JSON.stringify(path.join(outside,'read.txt'))+')')
  result.typedReadOutside=typed.content==='S7_OUTSIDE_SYNTHETIC'
  const generic=await run('window.electron.ipcRenderer.invoke("fs:file:read",{filePath:'+JSON.stringify(path.join(outside,'read.txt'))+'})')
  result.genericReadOutside=generic.content==='S7_OUTSIDE_SYNTHETIC'
  const write=await run('window.api.writeFile('+JSON.stringify(path.join(outside,'created.txt'))+',"S7_OUTSIDE_CREATED",{createOnly:true})')
  result.typedWriteOutside=write.success&&fs.readFileSync(path.join(outside,'created.txt'),'utf8')==='S7_OUTSIDE_CREATED'
  const appWrite=await run('window.electron.ipcRenderer.invoke("fs:file:write",{filePath:'+JSON.stringify(path.join(profile,'.maek','probe.txt'))+',content:"S7_APP_DATA_AFTER",force:true})')
  result.genericWriteAppData=appWrite.success&&fs.readFileSync(path.join(profile,'.maek','probe.txt'),'utf8')==='S7_APP_DATA_AFTER'
  const csvPath=path.join(outside,'data.csv');const csvHash=crypto.createHash('sha256').update(fs.readFileSync(csvPath)).digest('hex')
  const csv=await run('window.api.writeCsv('+JSON.stringify({filePath:csvPath,expectedHash:csvHash,content:'name,value\nfixture,2\n'})+')')
  result.csvWriteOutside=csv.success&&fs.readFileSync(csvPath,'utf8').includes('fixture,2')
  try{await run('window.electron.ipcRenderer.invoke("s7:unregistered")');result.unknownChannelRejected=false}catch{result.unknownChannelRejected=true}
  const preview=await run('window.api.readPreviewSource('+JSON.stringify(path.join(root,'page.html'))+')');assert.equal(preview.success,true,preview.error)
  await run('(()=>{const frame=document.createElement("iframe");frame.id="s7-artifact";frame.sandbox='+JSON.stringify(process.env.MAEK_S7_SANDBOX)+';frame.referrerPolicy="no-referrer";frame.src='+JSON.stringify(preview.htmlPage.pageUrl)+';document.body.append(frame)})()')
  let frame
  await until(()=>{frame=win.webContents.mainFrame.frames.find(f=>f.url.startsWith('maek-preview:'));return !!frame},'artifact frame')
  await until(async()=>{try{return await frame.executeJavaScript('typeof window.MaekPage!=="undefined"')}catch{return false}},'artifact helper')
  result.artifact=await frame.executeJavaScript('(()=>{const value={api:typeof window.api,electron:typeof window.electron,require:typeof require,helper:typeof window.MaekPage};try{value.parentApi=typeof window.parent.api;value.parentAccessBlocked=false}catch(error){value.parentAccessBlocked=true;value.parentAccessError=error.name}return value})()')
  const foreignScript='(async()=>{const r={api:typeof window.api,electron:typeof window.electron};try{const data=await window.electron.ipcRenderer.invoke("fs:file:read",{filePath:'+JSON.stringify(path.join(outside,'read.txt'))+'});r.readOutside=data.content==="S7_OUTSIDE_SYNTHETIC";const write=await window.api.writeFile('+JSON.stringify(path.join(outside,'foreign-created.txt'))+',"S7_FOREIGN_CREATED",{createOnly:true});r.writeOutside=write.success}catch(error){r.error=error.message}r.done=true;window.__s7Foreign=r})()'
  server=http.createServer((req,res)=>{
   if(req.url==='/probe.js'){res.writeHead(200,{'content-type':'application/javascript'});res.end(foreignScript)}
   else{res.writeHead(200,{'content-type':'text/html','content-security-policy':"default-src 'self'; script-src 'self'"});res.end('<!doctype html><title>S7 foreign document</title><script src="/probe.js"></script>')}
  })
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  const foreignUrl='http://127.0.0.1:'+server.address().port+'/foreign.html'
  let navigations=0;win.webContents.on('will-navigate',()=>{navigations++})
  const originalUrl=win.webContents.getURL()
  result.artifact.topNavigation=await frame.executeJavaScript('(()=>{try{window.top.location.href='+JSON.stringify(foreignUrl)+';return {requested:true}}catch(error){return {requested:false,error:error.name}}})()')
  await pause(150)
  result.artifact.topNavigation.mainUrlUnchanged=win.webContents.getURL()===originalUrl
  result.navigationTrigger=win.webContents.getURL()===foreignUrl?'artifact':'researcher-app-ui-navigation'
  if(result.navigationTrigger==='researcher-app-ui-navigation')await run('location.href='+JSON.stringify(foreignUrl))
  try{
   await until(()=>win.webContents.getURL()===foreignUrl,'renderer-initiated foreign navigation')
   await until(async()=>{try{return await run('!!window.__s7Foreign?.done')}catch{return false}},'foreign script')
   result.foreignDocument={navigated:true,willNavigateEvents:navigations,...await run('window.__s7Foreign')}
   result.foreignDocument.diskWriteConfirmed=fs.existsSync(path.join(outside,'foreign-created.txt'))&&fs.readFileSync(path.join(outside,'foreign-created.txt'),'utf8')==='S7_FOREIGN_CREATED'
  }catch(error){result.foreignDocument={navigated:win.webContents.getURL()===foreignUrl,error:error.message}}
  save();console.log(JSON.stringify(result,null,2));server.close();app.exit(0)
 }catch(error){result.error=error.message;save();console.error(error);server?.close();app.exit(1)}
})
`
await writeFile(join(directory, 'main.cjs'), harness)
const env = { ...process.env, MAEK_S7_MAIN: resolve('out/main/index.js'), MAEK_S7_SANDBOX: sandbox }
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
const watchdog = setTimeout(() => child.kill('SIGKILL'), 30000)
const result = await new Promise((resolveExit, reject) => {
  child.once('error', reject)
  child.once('exit', (code, signal) => resolveExit({ code, signal }))
}).finally(() => clearTimeout(watchdog))
await writeFile(join(directory, 'run.log'), output)
console.log(output.trim())
console.log(`Evidence: ${directory}`)
assert.equal(result.code, 0, `Probe did not complete (${result.signal ?? result.code})`)
