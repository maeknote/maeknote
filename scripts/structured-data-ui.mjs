import { build } from 'esbuild'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const root = process.cwd()
const folder = await mkdtemp(join(tmpdir(), 'maek-structured-ui-'))
const renderer = `
import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {SpreadsheetEditor} from '${root}/src/renderer/features/spreadsheet/SpreadsheetEditor';
import {openSheet, closeCsv} from '${root}/src/renderer/features/spreadsheet/session';
import {DatabaseViewContainer} from '${root}/src/renderer/features/database/DatabaseViewContainer';
import {useWorkspaceStore} from '${root}/src/renderer/features/explorer/stores/workspaceStore';
import {ToastProvider} from '${root}/src/renderer/shared/components';
const fixture=await window.api.fixture();
const bytes=new TextEncoder().encode(fixture.raw).buffer;
useWorkspaceStore.setState({rootPath:fixture.workspace,databases:[fixture.meta]});
const tab={id:fixture.file,name:'Data.csv',previewFormat:'csv',viewKind:'preview'};
window.harness={session:()=>openSheet(fixture.file,bytes),close:()=>closeCsv(fixture.file)};
function App(){const [mode,setMode]=useState('csv');return <ToastProvider><button id="csv" onClick={()=>setMode('csv')}>CSV</button><button id="db" onClick={()=>setMode('db')}>Database</button><button id="hide" onClick={()=>setMode('hidden')}>Hide</button><div style={{height:'calc(100vh - 30px)'}}>{mode==='csv'?<SpreadsheetEditor tab={tab} source={{bytes}}/>:mode==='db'?<DatabaseViewContainer databaseFolderPath={fixture.workspace+'/Records'}/>:null}</div></ToastProvider>};
createRoot(document.getElementById('root')).render(<App/>);
`
await build({
  stdin: { contents: renderer, loader: 'tsx', resolveDir: root },
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'esnext',
  jsx: 'automatic',
  define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"development"' },
  loader: { '.woff': 'file', '.woff2': 'file', '.ttf': 'file', '.png': 'file' },
  outfile: join(folder, 'renderer.js'),
  alias: { '@renderer': root + '/src/renderer', '@shared': root + '/src/shared' }
})
await writeFile(
  join(folder, 'index.html'),
  '<!doctype html><html><head><link rel="stylesheet" href="renderer.css"><link rel="stylesheet" href="design.css"></head><body style="margin:0"><div id="root"></div><script type="module" src="renderer.js"></script></body></html>'
)
await writeFile(
  join(folder, 'preload.cjs'),
  `const {contextBridge,ipcRenderer}=require('electron');const api={fixture:()=>ipcRenderer.invoke('fixture'),writeCsv:(req)=>ipcRenderer.invoke('csv:write',req),readPreviewSource:(path)=>ipcRenderer.invoke('preview',path),databaseGetRows:(workspacePath,databaseId)=>ipcRenderer.invoke('database:getRows',{workspacePath,databaseId}),onDatabaseSyncProgress:()=>()=>{},databaseSync:(workspacePath,databaseId)=>ipcRenderer.invoke('database:sync',{workspacePath,databaseId}),databaseGetAll:(workspacePath)=>ipcRenderer.invoke('database:getAll',{workspacePath}),databaseSetActiveView:(workspacePath,databaseId,viewId)=>ipcRenderer.invoke('database:setActiveView',{workspacePath,databaseId,viewId}),controls:(value)=>ipcRenderer.invoke('controls',value),metrics:()=>ipcRenderer.invoke('metrics'),databaseUpdateView:(workspacePath,databaseId,viewId,patch)=>ipcRenderer.invoke('database:updateView',{workspacePath,databaseId,viewId,...patch}),databaseUpdateSchema:(workspacePath,databaseId,schema,expectedUpdatedAt)=>ipcRenderer.invoke('database:updateSchema',{workspacePath,databaseId,schema,expectedUpdatedAt}),databaseUpdateCell:(workspacePath,databaseId,rowId,columnName,value,expectedRowHash,expectedUpdatedAt)=>ipcRenderer.invoke('database:updateCell',{workspacePath,databaseId,rowId,columnName,value,expectedRowHash,expectedUpdatedAt}),onDatabaseRowsChanged:(callback)=>{const listener=(_event,payload)=>callback(payload);ipcRenderer.on('rows',listener);return ()=>ipcRenderer.removeListener('rows',listener)},onFileChange:()=>()=>{},saveRecentFiles:async()=>({success:true}),setPinchZoomEnabled:async()=>{}};contextBridge.exposeInMainWorld('api',api)`
)
const main = `
import {app,BrowserWindow,ipcMain} from 'electron';import {mkdir,writeFile,readFile} from 'fs/promises';import path from 'path';
import {registerCsvHandlers} from '${root}/src/main/maek/csvFiles';import {registerDatabaseHandlers} from '${root}/src/main/maek/databaseHandlers';import {getDatabaseDb,createDatabaseRecord,closeAllDatabaseDbs} from '${root}/src/main/maek/databaseDb';import {writeDatabaseManifestForMeta} from '${root}/src/main/maek/databaseManifest';
setTimeout(()=>{console.error('UI regression timed out');app.exit(1)},20000);app.setPath('userData',${JSON.stringify(join(folder, 'profile'))});
await app.whenReady();const workspace=${JSON.stringify(join(folder, 'workspace'))};await mkdir(workspace+'/Records',{recursive:true});const file=workspace+'/Data.csv';const raw='Name,Amount,Formula\\nKeep,4,=B2*2\\nHide,6,=SUM(B2:B3)\\nKeep,8,=B4+1\\n';await writeFile(file,raw);const db=await getDatabaseDb(workspace);const meta=createDatabaseRecord(db,{folderPath:'Records',name:'Records',schema:[{id:'status',name:'Status',type:'select',options:['One','Two'],order:0},{id:'due',name:'Due',type:'date-range',order:1}],viewType:'table'});await writeDatabaseManifestForMeta(workspace,meta);await writeFile(workspace+'/Records/Note.md','---\\nStatus: One\\nDue: {start: 2026-10-22, end: 2026-10-24}\\n---\\n\\nBody\\n');registerCsvHandlers(ipcMain);let controls={},syncCount=0;ipcMain.handle('controls',(_,value)=>{controls=value;if(value.refreshFailure){controls.failSync=true;window.webContents.send('rows',{workspacePath:workspace,databaseId:meta.id})}return true});ipcMain.handle('metrics',()=>({syncCount}));registerDatabaseHandlers({handle:(channel,handler)=>ipcMain.handle(channel,async(event,request)=>{if(channel==='database:sync'){syncCount++;if(controls.failSync){controls.failSync=false;return {success:false,error:'Injected refresh failure'}}}if(channel==='database:setActiveView'){await new Promise(r=>setTimeout(r,120));if(controls.failView){controls.failView=false;return {success:false,error:'Injected view save failure'}}}if(channel==='database:updateCell'&&controls.failCell){controls.failCell=false;return {success:false,error:'Injected cell save failure'}}if(channel==='database:updateSchema'&&controls.failSchema){controls.failSchema=false;return {success:false,error:'Injected schema save failure'}}return handler(event,request)})});ipcMain.handle('fixture',()=>({workspace,file,raw,meta}));ipcMain.handle('preview',async(_,filePath)=>({success:true,bytes:Uint8Array.from(await readFile(filePath)).buffer}));
const window=new BrowserWindow({show:false,width:1280,height:850,webPreferences:{preload:${JSON.stringify(join(folder, 'preload.cjs'))},sandbox:false}});window.webContents.on('console-message',(event)=>{if(event.level==='error')console.log('renderer:',event.message)});window.webContents.on('render-process-gone',(_event,details)=>console.log('renderer gone',details));await window.loadFile(${JSON.stringify(join(folder, 'index.html'))});
await new Promise(r=>setTimeout(r,1000));
await writeFile(${JSON.stringify(join(folder, 'csv-screenshot.png'))},(await window.webContents.capturePage()).toPNG());
const result=await window.webContents.executeJavaScript(\`(async()=>{
 const checks=[];const wait=()=>new Promise(r=>setTimeout(r,100));const assert=(v,m)=>{if(!v)throw new Error(m);checks.push(m)};
 const text=(e,value)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,value);e.dispatchEvent(new Event('input',{bubbles:true}))};
 const formula=()=>document.querySelector('[aria-label="Formula or cell value"]');
 const click=(name)=>{const button=[...document.querySelectorAll('button,[role="menuitem"]')].find(b=>b.textContent.trim()===name||b.getAttribute('aria-label')===name);if(!button)throw new Error('No button named '+name);button.click()};
 const cell=(row,col)=>document.querySelector('[aria-rowindex="'+row+'"] [aria-colindex="'+col+'"]');
 const choose=(row,col)=>{cell(row,col).dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0}));window.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))};
 assert(!!formula(),'CSV mounted');assert(cell(2,3).textContent==='8','Formula result displayed');
 choose(2,1);await wait();formula().focus();text(formula(),'Saved draft');await wait();click('Save (unsaved changes)');await wait();assert(!window.harness.session().dirty,'Formula draft saved through toolbar');
 choose(3,1);await wait();formula().focus();formula().dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));text(formula(),'Composed');await wait();click('Save (unsaved changes)');await wait();assert(window.harness.session().dirty,'IME blocks premature flush');formula().dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'Composed'}));await wait();click('Save (unsaved changes)');await wait();assert(window.harness.session().document.rows[2].cells[0]==='Composed','IME final value preserved');
 choose(4,1);await wait();formula().focus();text(formula(),'Remount draft');await wait();document.querySelector('#hide').click();await wait();document.querySelector('#csv').click();await wait();assert(formula().value==='Remount draft','Draft and selection survive view unmount');
 await window.harness.session().save();await wait();
 click('Freeze panes');await wait();click('Freeze first row');await wait();assert(window.harness.session().view.frozenRows===1,'Freeze setting applied');
 choose(1,1);await wait();formula().focus();text(formula(),'Frozen header');await wait();await window.harness.session().save();await wait();assert(window.harness.session().document.rows[0].cells[0]==='Frozen header','Frozen row remains editable');
 const resize=document.querySelector('.csv-resize');const resizeX=resize.getBoundingClientRect().x;resize.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:resizeX}));window.dispatchEvent(new PointerEvent('pointermove',{clientX:resizeX+40}));window.dispatchEvent(new PointerEvent('pointerup'));await wait();assert(window.harness.session().view.widths[0]===180,'Column resize is stored separately from data');
 choose(2,1);await wait();document.querySelector('.csv-grid-shell').focus();const data=new DataTransfer();document.querySelector('.csv-editor').dispatchEvent(new ClipboardEvent('cut',{bubbles:true,clipboardData:data}));await wait();assert(window.harness.session().document.rows[1].cells[0]==='Saved draft','Cut leaves source until paste');choose(4,1);await wait();document.querySelector('.csv-editor').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,clipboardData:data}));await wait();assert(window.harness.session().document.rows[1].cells[0]===''&&window.harness.session().document.rows[3].cells[0]==='Saved draft','Paste commits cut and destination together');
 click('Undo');await wait();assert(window.harness.session().document.rows[1].cells[0]==='Saved draft','Undo restores cut source');
 document.querySelector('[aria-label="Filter A"]').click();await wait();text(document.querySelector('[aria-label="Filter value"]'),'Saved');await wait();click('Find');await wait();text(document.querySelector('[aria-label="Find text"]'),'draft');text(document.querySelector('[aria-label="Replacement text"]'),'done');await wait();click('Replace all');await wait();assert(window.harness.session().document.rows[1].cells[0]==='Saved done'&&window.harness.session().document.rows[3].cells[0]==='Remount draft','Filtered Replace all preserves hidden rows');click('Clear filters');await wait();const filterType=document.querySelector('[aria-label="Filter type"]');filterType.value='value';filterType.dispatchEvent(new Event('change',{bubbles:true}));await wait();click('Select no values');await wait();document.querySelector('[aria-label="Filter value: Saved done"]').click();await wait();document.querySelector('[aria-label="Filter value: Composed"]').click();await wait();assert(document.querySelector('.csv-status').textContent.includes('2 / 5 rows'),'Value filter supports multiple selected values');click('Clear filters');await wait();
 document.querySelector('#db').click();await wait();await wait();assert(document.body.textContent.includes('Note'),'Database snapshot mounted');assert(document.body.textContent.includes('One'),'Database row field visible');
 await window.api.controls({failCell:true});click('One');await wait();click('Two');await wait();assert(document.body.textContent.includes('Your draft is still open'),'Failed DB cell keeps editor and draft');click('Two');await wait();assert(!document.body.textContent.includes('Your draft is still open'),'Successful DB retry closes editor');
 await window.api.controls({failSchema:true});click('Two');await wait();const optionInput=document.querySelector('input[placeholder="Add option…"]');assert(!!optionInput,'Option editor opened');text(optionInput,'New option');await wait();document.querySelector('[aria-label="Add option"]').click();await wait();assert(optionInput.value==='New option'&&document.body.textContent.includes('Could not save option'),'Failed option creation preserves draft');document.querySelector('[aria-label="Add option"]').click();await wait();await wait();assert(!document.body.textContent.includes('Could not save option')&&document.body.textContent.includes('New option'),'Option creation saves schema before row value');
 const before=(await window.api.metrics()).syncCount;click('Timeline');click('Calendar');click('Kanban');await wait();await wait();await wait();await wait();assert(document.body.textContent.includes('Note'),'Rapid view switches preserve row snapshot');assert((await window.api.metrics()).syncCount===before,'View switches reuse shared rows without sync');
 await window.api.controls({failView:true});click('Timeline');await wait();await wait();await wait();assert(document.body.textContent.includes('Injected view save failure'),'Failed view save is visible');assert(document.body.textContent.includes('Note'),'View rollback preserves successful snapshot');
 await window.api.controls({refreshFailure:true});await wait();await wait();assert(document.body.textContent.includes('Injected refresh failure')&&document.body.textContent.includes('Note'),'Refresh failure preserves successful rows and exposes retry');
 return checks;
})()\`);
await writeFile(${JSON.stringify(join(folder, 'screenshot.png'))},(await window.webContents.capturePage()).toPNG());console.log(JSON.stringify({result,folder:${JSON.stringify(folder)}}));closeAllDatabaseDbs();app.exit(0);
`
const split = main.indexOf('app.setPath')
const wrapped =
  main.slice(0, split) +
  '(async()=>{' +
  main.slice(split) +
  '})().catch(error=>{console.error(error);require("electron").app.exit(1)})'
await build({
  stdin: { contents: wrapped, loader: 'ts', resolveDir: root },
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'esnext',
  outfile: join(folder, 'main.cjs'),
  packages: 'external',
  banner: { js: 'module.paths.unshift(' + JSON.stringify(join(root, 'node_modules')) + ');' }
})
const { execFileSync } = await import('node:child_process')
execFileSync(
  join(root, 'node_modules/.bin/tailwindcss'),
  ['-i', join(root, 'src/renderer/shared/design/css/index.css'), '-o', join(folder, 'design.css')],
  { stdio: 'pipe' }
)
const electron = createRequire(import.meta.url)('electron')
const child = spawn(electron, [join(folder, 'main.cjs')], {
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '' }
})
child.on('exit', (code) => {
  process.exitCode = code ?? 1
})
console.log('UI evidence: ' + folder)
