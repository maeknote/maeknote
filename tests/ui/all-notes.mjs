import { build } from 'esbuild'
import { mkdtemp, writeFile, rm, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { spawn, execFileSync } from 'node:child_process'
const root = process.cwd()
const screenshotIndex = process.argv.indexOf('--screenshots')
const screenshots = screenshotIndex >= 0 ? resolve(process.argv[screenshotIndex + 1]) : null
if (screenshots) await mkdir(screenshots, { recursive: true })
const folder = await mkdtemp(join(tmpdir(), 'maek-all-notes-ui-'))
try {
  await build({
    stdin: {
      contents: `
import React from 'react';import {createRoot} from 'react-dom/client';
import {DatabaseViewContainer} from '${root}/src/renderer/features/database/DatabaseViewContainer';
import {ToastProvider} from '${root}/src/renderer/shared/components';
import {AllNotesRow} from '${root}/src/renderer/features/explorer/components/AllNotesRow';
import {useWorkspaceStore} from '${root}/src/renderer/features/explorer/stores/workspaceStore';
window.meta={id:'db',folderPath:'',name:'All notes',schema:[],views:[{id:'view',name:'Table',type:'table',config:{}}],activeViewId:'view',viewType:'table',viewConfig:{type:'table',config:{}},createdAt:0,updatedAt:0};
window.calls=0;window.listeners=new Set();window.api={
onDatabaseRowsChanged:()=>()=>{},databaseGetRows:async()=>({success:true,rows:[]}),
onDatabaseSyncProgress:fn=>{window.listeners.add(fn);return()=>window.listeners.delete(fn)},
databaseEnsureWorkspace:()=>{window.calls++;return new Promise(resolve=>window.finish=resolve)}
};
useWorkspaceStore.setState({rootPath:'/w',databases:[],setFileOpenIntent:intent=>window.intent=intent});
window.progress=event=>window.listeners.forEach(fn=>fn(event));
const mount=createRoot(document.getElementById('root'));
window.render=show=>mount.render(<ToastProvider><div style={{height:"100vh",display:"flex",flexDirection:"column"}}><div style={{padding:"12px 20px",borderBottom:"1px solid var(--color-border)"}}><AllNotesRow rootPath="/w"/></div><div style={{flex:1,minHeight:0}}>{show&&<DatabaseViewContainer databaseFolderPath="/w"/>}</div></div></ToastProvider>);
window.render(true);
`,
      loader: 'tsx',
      resolveDir: root
    },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    jsx: 'automatic',
    alias: { '@renderer': resolve('src/renderer'), '@shared': resolve('src/shared') },
    define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"development"' },
    loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.png': 'file' },
    outfile: join(folder, 'renderer.js')
  })
  if (screenshots)
    execFileSync(
      join(root, 'node_modules/.bin/tailwindcss'),
      [
        '-i',
        join(root, 'src/renderer/shared/design/css/index.css'),
        '-o',
        join(folder, 'design.css')
      ],
      { stdio: 'pipe' }
    )
  await writeFile(
    join(folder, 'preload.cjs'),
    `const {contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('captureFixture',(name)=>ipcRenderer.invoke('capture-fixture',name))`
  )
  await writeFile(
    join(folder, 'index.html'),
    '<html data-theme="dark"><head><link rel="stylesheet" href="design.css"><link rel="stylesheet" href="renderer.css"></head><body style="margin:0;background:var(--color-surface-base);color:var(--color-neutral-ink)"><div id="root"></div><script type="module" src="./renderer.js"></script></body></html>'
  )
  const checks = `(async()=>{
const wait=ms=>new Promise(r=>setTimeout(r,ms));const assert=(v,m)=>{if(!v)throw Error(m)};
assert(window.calls===1,'one initial ensure');
document.querySelector('button').click();assert(window.intent?.fileId==='/w','opens before sync returns');
await wait(350);assert(document.body.textContent.includes('Finding notes'),'finding state');
window.progress({databaseId:'db',phase:'finding',done:12400});await wait(30);
assert(document.body.textContent.includes('12,400 found'),'finding count');await window.captureFixture('finding');
window.progress({databaseId:'db',phase:'indexing',done:500,total:34000});await wait(30);
assert(document.querySelector('[role=progressbar]').getAttribute('aria-valuenow')==='500','indexing progress');window.progress({databaseId:'db',phase:'indexing',done:12000,total:34000});await wait(50);await window.captureFixture('indexing');
window.render(false);await wait(30);window.render(true);await wait(350);
window.progress({databaseId:'db',phase:'indexing',done:1000,total:34000});await wait(30);
assert(document.body.textContent.includes('1,000 of 34,000'),'reopen progress');
window.finish({success:false,error:'Permission denied'});await wait(30);
assert(document.body.textContent.includes('Permission denied'),'failure reason');await window.captureFixture('error');
[...document.querySelectorAll('button')].find(b=>b.textContent==='Try again').click();await wait(30);
assert(window.calls===3,'retry starts ensure');
window.finish({success:true,database:window.meta});await wait(150);
assert(document.body.textContent.includes('0 rows'),'retry renders table');
assert(window.calls===3,'table consumes initial index without another sync');
assert(!document.querySelector('[inert]'),'completed table is interactive');
window.render(false);await wait(30);window.render(true);await wait(30);
assert(window.calls===4,'reopen starts one refresh');
assert(document.querySelector('[inert]'),'stored table is read-only during refresh');
window.render(false);await wait(30);window.render(true);await wait(30);
assert(window.calls===4,'reopen during refresh shares pending work');
window.finish({success:true,database:window.meta});await wait(100);
assert(!document.querySelector('[inert]'),'reopened table becomes interactive when refresh completes');
return 'All notes immediate open, finding, indexing, reopen, failure and retry passed'
})()`
  await writeFile(
    join(folder, 'main.cjs'),
    `
const {app,BrowserWindow,ipcMain}=require('electron');const {writeFile}=require('node:fs/promises');
app.setPath('userData',${JSON.stringify(join(folder, 'profile'))});
setTimeout(()=>app.exit(1),15000);
app.whenReady().then(async()=>{
const win=new BrowserWindow({show:false,width:1000,height:640,backgroundColor:'#181818',webPreferences:{preload:${JSON.stringify(join(folder, 'preload.cjs'))}}});
ipcMain.handle('capture-fixture',async(_event,name)=>{const output=${JSON.stringify(screenshots)};if(output)await writeFile(require('node:path').join(output,name+'.png'),(await win.webContents.capturePage()).toPNG())});
await win.loadFile(${JSON.stringify(join(folder, 'index.html'))});
await new Promise(r=>setTimeout(r,500));
console.log(await win.webContents.executeJavaScript(${JSON.stringify(checks)}));app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
`
  )
  const code = await new Promise((done) => {
    spawn(createRequire(import.meta.url)('electron'), [join(folder, 'main.cjs')], {
      stdio: 'inherit',
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '' }
    }).on('exit', done)
  })
  if (code !== 0) throw new Error('All notes UI test failed')
} finally {
  await rm(folder, { recursive: true, force: true })
}
