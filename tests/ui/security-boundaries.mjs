// Real production UI, real IPC/files, synthetic profile. Native dialogs and OS trash/app delegation
// are the only substituted boundaries. CDP/keyboard inputs exercise native file sources.
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, realpath } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import electron from 'electron'
import * as XLSX from 'xlsx'
const directory = await realpath(await mkdtemp(join(tmpdir(), 'maek-security-app-')))
await mkdir(join(directory, 'workspace'))
await mkdir(join(directory, 'outside'))
await mkdir(join(directory, 'profile'))
await writeFile(
  join(directory, 'workspace/note.md'),
  '---\nstatus: active\n---\n# Note\n\nOriginal note.\n'
)
await writeFile(join(directory, 'workspace/table.csv'), 'name,value\nrow,1\n')
await writeFile(join(directory, 'workspace/data.json'), '{"count":1}')
await writeFile(join(directory, 'workspace/run.command'), '#!/bin/sh\nprintf "synthetic fixture"\n')
await writeFile(
  join(directory, 'workspace/pixel.png'),
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j5XkAAAAASUVORK5CYII=',
    'base64'
  )
)
const book = XLSX.utils.book_new()
XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Fixture workbook', 7]]), 'Sheet1')
await writeFile(
  join(directory, 'workspace/book.xlsx'),
  XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
)
const objects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << >> /Contents 4 0 R >>',
  '<< /Length 0 >>\nstream\n\nendstream'
]
let pdf = '%PDF-1.4\n'
const offsets = [0]
for (const [i, object] of objects.entries()) {
  offsets.push(Buffer.byteLength(pdf))
  pdf += `${i + 1} 0 obj\n${object}\nendobj\n`
}
const xref = Buffer.byteLength(pdf)
pdf += `xref\n0 5\n0000000000 65535 f \n${offsets
  .slice(1)
  .map((n) => String(n).padStart(10, '0') + ' 00000 n \n')
  .join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
await writeFile(join(directory, 'workspace/sample.pdf'), pdf)
await writeFile(join(directory, 'outside/private.txt'), 'FIXTURE_PRIVATE_FIXTURE')
await writeFile(join(directory, 'outside/dropped.txt'), 'FIXTURE_NATIVE_DROP')
await writeFile(join(directory, 'outside/pasted.txt'), 'FIXTURE_NATIVE_PASTE')
await writeFile(
  join(directory, 'workspace/page.html'),
  `<!doctype html><script src="_api/page.js"></script><h1>Artifact</h1><button id="save">Save</button><button id="query">Query</button><script>document.querySelector('#save').onclick=async()=>{try{const p=await MaekPage.connect();const d=await p.json('data.json');d.value={count:9};await d.save();window.saved=true}catch(e){window.failure=e.message}};document.querySelector('#query').onclick=async()=>{try{const p=await MaekPage.connect();window.notes=await p.query({})}catch(e){window.failure=e.message}}</script>`
)
await writeFile(
  join(directory, 'profile/maeknote-app-config.json'),
  JSON.stringify({
    hasCompletedInitialWorkspaceSetup: true,
    hasSeenOnboarding: true,
    lastWorkspacePath: null,
    workspaceFolders: [],
    maekWorkspaces: []
  })
)
const seed = String.raw`
const {app,BrowserWindow,session}=require('electron');const path=require('node:path');
app.setPath('userData',path.join(__dirname,'profile'));
app.whenReady().then(async()=>{try{const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});await win.loadFile(process.env.MAEK_SECURITY_OLD_UI);await win.webContents.executeJavaScript('localStorage.setItem('+JSON.stringify('csv-view:'+path.join(__dirname,'workspace/table.csv'))+',JSON.stringify({header:true,widths:{0:180}}));localStorage.setItem("not-a-view-permission","must-not-migrate")');session.defaultSession.flushStorageData();await new Promise(r=>setTimeout(r,200));app.exit(0)}catch(error){console.error(error);app.exit(1)}})
`
await writeFile(join(directory, 'seed.cjs'), seed)
const seedEnv = { ...process.env, MAEK_SECURITY_OLD_UI: resolve('out/renderer/index.html') }
delete seedEnv.ELECTRON_RUN_AS_NODE
const seedChild = spawn(electron, [join(directory, 'seed.cjs')], {
  env: seedEnv,
  stdio: ['ignore', 'pipe', 'pipe']
})
let seedOutput = ''
seedChild.stdout.on('data', (v) => {
  seedOutput += v
})
seedChild.stderr.on('data', (v) => {
  seedOutput += v
})
const seedTimer = setTimeout(() => seedChild.kill('SIGKILL'), 15000)
const seedCode = await new Promise((done, reject) => {
  seedChild.once('exit', done)
  seedChild.once('error', reject)
}).finally(() => clearTimeout(seedTimer))
await writeFile(join(directory, 'seed.log'), seedOutput)
assert.equal(seedCode, 0, seedOutput)
const harness = String.raw`
const {app,BrowserWindow,dialog,clipboard,ClipboardItem,shell}=require('electron')
const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');const {pathToFileURL}=require('node:url')
const base=__dirname,root=path.join(base,'workspace'),outside=path.join(base,'outside'),profile=path.join(base,'profile')
app.setPath('userData',profile);fs.mkdirSync(path.join(base,'logs'),{recursive:true});app.setPath('logs',path.join(base,'logs'))
const evidence={passed:[],errors:[]};const save=()=>fs.writeFileSync(path.join(base,'results.json'),JSON.stringify(evidence,null,2))
process.on('uncaughtException',e=>{evidence.errors.push(e.stack);save();console.error(e);app.exit(1)})
setTimeout(()=>{console.error('Security regression timed out');save();app.exit(124)},90000)
const hidden=process.platform!=='linux';if(hidden)BrowserWindow.prototype.show=function(){}
dialog.showOpenDialog=async()=>({canceled:false,filePaths:[root]})
shell.trashItem=async(file)=>{fs.unlinkSync(file)}
shell.openExternal=async()=>{}
const delegated=[];let executionChoice=1,prompts=0
shell.openPath=async(file)=>{delegated.push(file);return ''}
dialog.showMessageBox=async()=>{prompts++;return {response:executionChoice}}
require(process.env.MAEK_SECURITY_MAIN)
const pause=ms=>new Promise(r=>setTimeout(r,ms))
async function until(check,label){for(let i=0;i<300;i++){if(await check())return;await pause(30)}throw Error('Timeout: '+label)}
app.whenReady().then(async()=>{
 try{
  app.dock?.hide()
  const main=()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().startsWith('maek-app:'))
  await until(()=>!!main(),'main window');const win=main();if(hidden)win.hide()
  win.webContents.on('console-message',e=>{if(e.level==='error')evidence.errors.push(e.message)})
  const run=code=>win.webContents.executeJavaScript(code)
  await until(async()=>{try{return await run('!!window.api && [...document.querySelectorAll("button")].some(b=>b.textContent.trim()==="Open Folder")')}catch{return false}},'usable empty UI')
  assert.equal(new URL(win.webContents.getURL()).protocol,'maek-app:')
  assert.equal(await run('typeof window.electron'),'undefined')
  const migrated=await run('JSON.parse(localStorage.getItem('+JSON.stringify('csv-view:'+path.join(root,'table.csv'))+')||"null")')
  assert.equal(migrated.header,true);assert.equal(migrated.widths['0'],180)
  assert.equal(await run('localStorage.getItem("not-a-view-permission")'),null)
  evidence.passed.push('production custom origin, CSV preference migration and no generic bridge')
  const denied=async(code,label)=>{let blocked=false;try{const r=await run(code);blocked=r?.success===false}catch(error){blocked=/not allowed|Select.*workspace|managed|not from|native paste/.test(error.message)}assert.equal(blocked,true,label)}
  await denied('window.api.setWindowWorkspaceContext({workspacePath:'+JSON.stringify(outside)+'})','unselected root')
  await run('[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Open Folder").click()')
  await until(async()=>await run('document.querySelectorAll("[data-file-node]").length>=4'),'workspace tree')
  evidence.passed.push('normal Open Folder UI, main-native approval, scan and watcher')
  const clickFile=async name=>{await run('(()=>{const row=[...document.querySelectorAll("[data-file-node]")].find(n=>n.textContent.includes('+JSON.stringify(name)+'));if(!row)throw Error("Missing file row");row.dispatchEvent(new MouseEvent("click",{bubbles:true}));row.dispatchEvent(new MouseEvent("dblclick",{bubbles:true}))})()')}
  await clickFile('note.md')
  await until(async()=>await run('!!document.querySelector(".tiptap.ProseMirror")'),'note editor')
  await run('(()=>{const el=document.querySelector(".tiptap.ProseMirror");el.focus();const r=document.createRange();r.selectNodeContents(el);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r)})()')
  win.webContents.insertText(' Fixture UI saved')
  await pause(120)
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'S',modifiers:['meta']});win.webContents.sendInputEvent({type:'keyUp',keyCode:'S',modifiers:['meta']})
  await until(()=>fs.readFileSync(path.join(root,'note.md'),'utf8').includes('Fixture UI saved'),'note disk save')
  evidence.passed.push('note tree open, real text input and keyboard save')
  await clickFile('pixel.png')
  await until(async()=>await run('[...document.images].some(i=>i.src.startsWith("blob:") && i.complete && i.naturalWidth===1)'),'Blob image preview')
  await clickFile('sample.pdf')
  await until(async()=>await run('!!document.querySelector("[data-pdf-page] canvas")'),'PDF canvas and worker')
  await clickFile('book.xlsx')
  await until(async()=>await run('document.body.textContent.includes("Fixture workbook")'),'XLSX worker and grid')
  evidence.passed.push('real image Blob preview, PDF worker canvas and XLSX worker grid under custom origin')
  for(const [code,label] of [
   ['window.api.readFile('+JSON.stringify(path.join(outside,'private.txt'))+')','outside read'],
   ['window.api.writeFile('+JSON.stringify(path.join(outside,'created.txt'))+',"no",{createOnly:true})','outside write'],
   ['window.api.importFile('+JSON.stringify(path.join(outside,'private.txt'))+','+JSON.stringify(root)+')','unselected import'],
   ['window.api.openWorkspacePath('+JSON.stringify(outside)+')','unselected scan'],
   ['window.api.databaseEnsureWorkspace('+JSON.stringify(outside)+')','unselected database'],
   ['window.api.readPreviewSource('+JSON.stringify(path.join(profile,'maeknote-app-config.json'))+')','profile read'],
   ['window.api.readXlsxPreview('+JSON.stringify({requestId:'forbidden',tabSessionId:'test',filePath:path.join(outside,'private.txt')})+')','worker outside read']])await denied(code,label)
  assert.equal(fs.existsSync(path.join(outside,'created.txt')),false)
  const fileBlocked=await run('(async()=>{try{await fetch('+JSON.stringify(pathToFileURL(path.join(outside,'private.txt')).href)+');return false}catch{return true}})()')
  assert.equal(fileBlocked,true)
  const original=win.webContents.getURL()
  await run('window.navigation.addEventListener("navigate",event=>event.stopImmediatePropagation(),{capture:true})')
  for(const destination of ['http://127.0.0.1:9/foreign.html',pathToFileURL(path.join(root,'page.html')).href,'data:text/html,<p>foreign</p>','about:blank']){
    await run('location.href='+JSON.stringify(destination));await pause(120);assert.equal(win.webContents.getURL(),original,destination)
  }
  await run('location.href=URL.createObjectURL(new Blob(["<p>foreign</p>"],{type:"text/html"}))');await pause(120);assert.equal(win.webContents.getURL(),original,'Blob document')
  const still=await run('window.api.readFile('+JSON.stringify(path.join(root,'note.md'))+')');assert.equal(still.success,true)
  evidence.passed.push('denied outside paths, root/DB/import escalation, direct file fetch and document navigation; legitimate read still works')
  await clickFile('page.html')
  await until(async()=>await run('!!document.querySelector("iframe[title=\\"page.html\\"]")'),'HTML preview')
  let frame;await until(()=>{frame=win.webContents.mainFrame.frames.find(f=>f.url.startsWith('maek-preview:'));return !!frame},'HTML frame')
  await until(async()=>{try{return await frame.executeJavaScript('!!document.querySelector("#save") && typeof window.MaekPage==="object"')}catch{return false}},'artifact scripts ready')
  assert.deepEqual(await frame.executeJavaScript('({api:typeof window.api,electron:typeof window.electron})'),{api:'undefined',electron:'undefined'})
  await frame.executeJavaScript('document.querySelector("#save").click()')
  await until(async()=>await run('!!document.querySelector(\'[aria-label="Page wants to save files"]\')'),'first save banner')
  await run('[...document.querySelectorAll(\'[aria-label="Page wants to save files"] button\')].find(b=>b.textContent.trim()==="Allow").click()')
  await until(()=>JSON.parse(fs.readFileSync(path.join(root,'data.json'),'utf8')).count===9,'artifact save disk')
  await frame.executeJavaScript('document.querySelector("#query").click()')
  await until(async()=>await run('!!document.querySelector(\'[aria-label="Page wants to read your notes"]\')'),'query permission banner')
  await run('[...document.querySelectorAll(\'[aria-label="Page wants to read your notes"] button\')].find(b=>b.textContent.trim()==="Allow").click()')
  await until(async()=>await frame.executeJavaScript('!!window.notes'),'query result')
  evidence.passed.push('real HTML UI, isolated scripts, MaekPage save/read banners and disk changes')
  await clickFile('table.csv')
  await until(async()=>await run('!!document.querySelector(\'[aria-label="Spreadsheet editor for table.csv"]\')'),'CSV editor')
  await run('[...document.querySelectorAll(\'[aria-label="Spreadsheet editor for table.csv"] [role="gridcell"]\')].find(c=>c.textContent==="1").dispatchEvent(new MouseEvent("dblclick",{bubbles:true}))')
  await until(async()=>await run('!!document.querySelector(\'[aria-label="Edit B2"]\')'),'CSV cell edit')
  await run('(()=>{const cell=document.querySelector(\'[aria-label="Edit B2"]\');cell.focus();cell.select()})()')
  await win.webContents.insertText('2')
  await until(async()=>await run('document.querySelector(\'[aria-label="Edit B2"]\')?.value==="2"'),'CSV native input')
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'})
  await until(async()=>await run('!!document.querySelector(\'[aria-label="Save (unsaved changes)"]\')'),'dirty CSV')
  await run('document.querySelector(\'[aria-label="Save (unsaved changes)"]\').click()')
  await until(()=>fs.readFileSync(path.join(root,'table.csv'),'utf8').includes('row,2'),'CSV disk save')
  evidence.passed.push('real CSV cell edit, input and conflict-checked UI save')
  assert.equal(await run('window.api.getFilePathForDrop(new File(["fake"],"fake.txt"))'),'')
  await run('window.__dropTrusted=false;window.addEventListener("drop",event=>{window.__dropTrusted=event.isTrusted},true)')
  if(!win.webContents.debugger.isAttached())win.webContents.debugger.attach('1.3')
  const tree=await run('(()=>{const r=document.querySelector(\'[role="tree"]\').getBoundingClientRect();return {x:r.left+35,y:r.bottom-5}})()')
  const drag={x:tree.x,y:tree.y,data:{items:[],files:[path.join(outside,'dropped.txt')],dragOperationsMask:1}}
  for(const type of ['dragEnter','dragOver','drop'])await win.webContents.debugger.sendCommand('Input.dispatchDragEvent',{type,...drag})
  await until(()=>fs.existsSync(path.join(root,'dropped.txt')) && fs.readFileSync(path.join(root,'dropped.txt'),'utf8')==='FIXTURE_NATIVE_DROP','actual native drag import')
  assert.equal(fs.readFileSync(path.join(root,'dropped.txt'),'utf8'),'FIXTURE_NATIVE_DROP')
  assert.equal(await run('window.__dropTrusted'),true)
  evidence.passed.push('native browser drag/drop through Explorer and File-backed preload proof')
  const externalPreview=await run('window.api.readPreviewSource('+JSON.stringify(path.join(outside,'dropped.txt'))+')');assert.equal(externalPreview.success,true)
  const remembered=JSON.parse(fs.readFileSync(path.join(profile,'.maek/file-access.json'),'utf8'));assert.ok(remembered.files.includes(path.join(outside,'dropped.txt')))
  await denied('window.api.writeFile('+JSON.stringify(path.join(outside,'dropped.txt'))+',"no",{force:true})','external selected file remains read-only')
  await denied('window.api.readFile('+JSON.stringify(path.join(outside,'private.txt'))+')','selected file does not grant its parent')
  // The native paste below needs the real clipboard, so its contents are put back afterwards.
  const kept={}
  for(const item of await clipboard.read())for(const type of item.types)if(['text/plain','text/html','image/png','text/uri-list'].includes(type))kept[type]=await item.getType(type)
  await clipboard.writeText(path.join(outside,'pasted.txt'))
  await run('window.dispatchEvent(new ClipboardEvent("paste",{bubbles:true}));window.dispatchEvent(new KeyboardEvent("keydown",{key:"v",metaKey:true,bubbles:true}))')
  await denied('window.api.importFile('+JSON.stringify(path.join(outside,'pasted.txt'))+','+JSON.stringify(root)+')','clipboard string alone')
  await run('document.querySelector(\'[role="tree"]\').focus()')
  win.webContents.sendInputEvent({type:'keyDown',keyCode:'V',modifiers:['meta']});win.webContents.sendInputEvent({type:'keyUp',keyCode:'V',modifiers:['meta']})
  await until(()=>fs.existsSync(path.join(root,'pasted.txt')) && fs.readFileSync(path.join(root,'pasted.txt'),'utf8')==='FIXTURE_NATIVE_PASTE','native keyboard paste import')
  assert.equal(fs.readFileSync(path.join(root,'pasted.txt'),'utf8'),'FIXTURE_NATIVE_PASTE')
  await (Object.keys(kept).length?clipboard.write([new ClipboardItem(kept)]):clipboard.clear())
  evidence.passed.push('exact external preview permission persists read-only; native paste works and synthetic paste/string-only source denied')
  await fs.promises.writeFile(path.join(root,'folder-test.txt'),'managed')
  const moved=await run('window.api.moveFile('+JSON.stringify(path.join(root,'folder-test.txt'))+','+JSON.stringify(path.join(root,'moved.txt'))+')');assert.equal(moved.success,true,moved.error)
  const copied=await run('window.api.copyFile('+JSON.stringify(path.join(root,'moved.txt'))+','+JSON.stringify(root)+')');assert.equal(copied.success,true,copied.error)
  const removed=await run('window.api.deleteFile('+JSON.stringify(copied.destPath)+',true)');assert.equal(removed.success,true,removed.error)
  assert.ok(removed.undoToken);const restored=await run('window.api.restoreSnapshot('+JSON.stringify(removed.undoToken)+')');assert.equal(restored.success,true,restored.error)
  evidence.passed.push('ordinary move/copy/delete paths stay usable')
  const ordinaryOpen=await run('window.api.openFileInDefaultApp('+JSON.stringify(path.join(root,'note.md'))+')');assert.equal(ordinaryOpen.success,true,ordinaryOpen.error)
  assert.equal(prompts,0);assert.deepEqual(delegated,[path.join(root,'note.md')])
  await run('window.api.openFileInDefaultApp('+JSON.stringify(path.join(root,'run.command'))+')');assert.equal(prompts,1);assert.equal(delegated.length,1)
  executionChoice=0
  const confirmedOpen=await run('window.api.openFileInDefaultApp('+JSON.stringify(path.join(root,'run.command'))+')');assert.equal(confirmedOpen.success,true,confirmedOpen.error)
  assert.equal(prompts,2);assert.equal(delegated.length,2)
  const unregistered=new BrowserWindow({show:false,webPreferences:{preload:path.join(path.dirname(process.env.MAEK_SECURITY_MAIN),'../preload/index.js'),sandbox:false}})
  await unregistered.loadURL(original)
  await until(async()=>{try{return await unregistered.webContents.executeJavaScript('!!window.api')}catch{return false}},'unregistered preload')
  let rejected=false;try{await unregistered.webContents.executeJavaScript('window.api.readFile('+JSON.stringify(path.join(root,'note.md'))+')')}catch(error){rejected=error.message.includes('not from the app document')}
  assert.equal(rejected,true,'same-URL unregistered contents rejected');unregistered.destroy()
  const newWindow=await run('window.api.openWorkspaceInNewWindow('+JSON.stringify({workspacePath:root})+')');assert.equal(newWindow.success,true,newWindow.error)
  let second;await until(()=>{second=BrowserWindow.getAllWindows().find(w=>w!==win && w.webContents.getURL().startsWith('maek-app:'));return !!second},'new window load')
  assert.ok(second)
  await until(async()=>{try{return await second.webContents.executeJavaScript('!!window.api && document.querySelectorAll("[data-file-node]").length>0')}catch{return false}},'second workspace window')
  assert.equal((await second.webContents.executeJavaScript('window.api.readFile('+JSON.stringify(path.join(root,'note.md'))+')')).success,true)
  await second.webContents.executeJavaScript('window.api.setWindowWorkspaceContext({workspacePath:null})')
  let afterSwitch=false;try{const r=await second.webContents.executeJavaScript('window.api.readFile('+JSON.stringify(path.join(root,'note.md'))+')');afterSwitch=r.success===false}catch{afterSwitch=true}
  assert.equal(afterSwitch,true)
  assert.equal((await run('window.api.readFile('+JSON.stringify(path.join(root,'note.md'))+')')).success,true)
  second.destroy()
  const reloaded=new Promise(resolve=>win.webContents.once('did-finish-load',resolve));win.webContents.reload();await reloaded
  await until(async()=>{try{return await run('!!window.api && document.querySelectorAll("[data-file-node]").length>0')}catch{return false}},'normal app reload and workspace restore')
  assert.equal((await run('window.api.readFile('+JSON.stringify(path.join(root,'note.md'))+')')).success,true)
  evidence.passed.push('unregistered same-URL window denied; normal new window and per-window workspace lifetime preserved')
  const deliberateDenials=[
    'Not allowed to load local resource: '+pathToFileURL(path.join(root,'page.html')).href,
    'Not allowed to navigate top frame to data URL: data:text/html,<p>foreign</p>'
  ]
  const unexpected=evidence.errors.filter(message=>!message.includes(pathToFileURL(path.join(outside,'private.txt')).href) && !deliberateDenials.includes(message))
  assert.deepEqual(unexpected,[],'Unexpected renderer errors')
  const screenshot=await win.webContents.capturePage();fs.writeFileSync(path.join(base,'final.png'),screenshot.toPNG())
  save();console.log(JSON.stringify(evidence,null,2));app.exit(0)
 }catch(error){evidence.failure=error.stack;save();console.error(error);app.exit(1)}
})
`
await writeFile(join(directory, 'main.cjs'), harness)
const env = {
  ...process.env,
  MAEK_SECURITY_MAIN: process.env.MAEK_TEST_MAIN ?? resolve('out/main/index.js')
}
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(electron, [join(directory, 'main.cjs')], {
  env,
  stdio: ['ignore', 'pipe', 'pipe']
})
let output = ''
child.stdout.on('data', (v) => {
  output += v
})
child.stderr.on('data', (v) => {
  output += v
})
const watchdog = setTimeout(() => child.kill('SIGKILL'), 95000)
const result = await new Promise((done, reject) => {
  child.once('error', reject)
  child.once('exit', (code, signal) => done({ code, signal }))
}).finally(() => clearTimeout(watchdog))
await writeFile(join(directory, 'run.log'), output)
console.log(output.trim())
console.log(`Evidence: ${directory}`)
assert.equal(result.code, 0, `Security regression failed (${result.signal ?? result.code})`)
