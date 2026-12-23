import { createRequire } from 'node:module'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn, spawnSync, execFileSync } from 'node:child_process'
// Each scenario uses a fresh Electron profile and real renderer hooks.
if (!process.argv[2]) {
  for (const [scenario, mode] of [
    ['success', 'mouse'],
    ['success', 'keyboard'],
    ['scroll', 'mouse'],
    ['outside', 'mouse'],
    ['reorder', 'keyboard'],
    ['no-value', 'keyboard'],
    ['cancel', 'keyboard'],
    ['same', 'keyboard'],
    ['failure', 'keyboard'],
    ['throw', 'keyboard'],
    ['unmount', 'keyboard'],
    ['roundtrip', 'keyboard']
  ]) {
    const result = spawnSync(process.execPath, [import.meta.filename, scenario, mode], {
      stdio: 'inherit'
    })
    if (result.status !== 0) process.exit(result.status ?? 1)
  }
  process.exit(0)
}
const root = process.cwd()
const require = createRequire(join(root, 'package.json'))
const { build } = require('esbuild')
const dir = await mkdtemp(join(tmpdir(), 'maek-kanban-blink-'))
const variant = process.argv[2] ?? 'success'
const mode = process.argv[3] ?? 'keyboard'
const renderer = `
import {ToastProvider} from '${root}/src/renderer/shared/components';
import React,{useState,useLayoutEffect} from 'react';import {createRoot} from 'react-dom/client';
import {KanbanBoard} from '${root}/src/renderer/features/database/kanban/KanbanBoard';
import {useDatabaseView} from '${root}/src/renderer/features/database/hooks/useDatabaseView';
import {useWorkspaceStore} from '${root}/src/renderer/features/explorer/stores/workspaceStore';
import {useKanbanBoard} from '${root}/src/renderer/features/database/kanban/useKanbanBoard';
window.trace=[];const log=(event,extra={})=>{window.trace.push({t:performance.now(),event,...extra})};
const group={id:'status',name:'Status',type:'select',order:0,options:['One','Two']};
const initial=[{id:'card',databaseId:'db',fileName:'Card.md',yamlData:{Status:'One'},sortOrder:0,fileHash:'hash'},{id:'sibling',databaseId:'db',fileName:'Sibling.md',yamlData:{Status:'One'},sortOrder:1,fileHash:'hash2'}];
const meta={id:'db',folderPath:'Records',schema:[group],updatedAt:1};
let disk=initial,changed,pending;window.calls=0;window.syncs=0;
useWorkspaceStore.setState({rootPath:'/fixture',databases:[meta]});
window.api={databaseGetRows:async()=>({success:true,rows:disk}),onDatabaseRowsChanged:fn=>{changed=fn;return ()=>{}},databaseSync:async()=>{window.syncs++;return {success:true,rows:disk}},databaseGetAll:async()=>({success:true,databases:[meta]}),databaseApplyKanbanDrop:request=>{window.calls++;log('ipc-start');return new Promise((resolve,reject)=>{pending={request,resolve,reject}})}};
window.settle=kind=>{if(!pending)throw Error('Missing pending save');if(kind==='throw'){pending.reject(Error('Injected save error'));return}if(kind==='failure'){pending.resolve({success:false,error:'Injected save failure'});return}disk=pending.request.orderedRowIds.map((id,i)=>{const row=disk.find(r=>r.id===id);if(pending.request.rowMove?.rowId!==id)return {...row,sortOrder:i};const yamlData={...row.yamlData};if(pending.request.rowMove.newValue===null)delete yamlData.Status;else yamlData.Status=pending.request.rowMove.newValue;return {...row,sortOrder:i,yamlData}});pending.resolve({success:true,rows:disk,database:meta})};
window.external=()=>{changed({workspacePath:'/fixture',databaseId:'db'})};
function snap(event){const card=document.querySelector('[data-rfd-draggable-id="card"]');log(event,{lane:card?.closest('[data-rfd-droppable-id]')?.getAttribute('data-rfd-droppable-id')??'clone-or-none',count:document.querySelectorAll('[data-rfd-draggable-id="card"]').length})}
new MutationObserver(()=>snap('dom')).observe(document.body,{subtree:true,childList:true});
function App(){const view=useDatabaseView('/fixture/Records');const {rows}=view;const handlers=useKanbanBoard({workspacePath:'/fixture',databaseId:'db',groupColumn:group,rows,laneOptions:group.options,applyAuthoritativeRows:view.applyAuthoritativeRows,suspendWatcher:view.suspendWatcher,resumeWatcher:view.resumeWatcher,reload:view.reload});
useLayoutEffect(()=>log('rows-committed',{status:rows[0]?.yamlData.Status}),[rows]);
return <div style={{display:'flex',height:600}}><KanbanBoard laneOptions={group.options} lanesByKey={new Map([...group.options,'__uncategorized__'].map(key=>[key,rows.filter(r=>(r.yamlData.Status??'__uncategorized__')===key).sort((a,b)=>a.sortOrder-b.sortOrder)]))} previewColumns={[]} laneColors={{}} onDragStart={handlers.onDragStart} onDragEnd={result=>{log('onDragEnd',{source:result.source,destination:result.destination});handlers.onDragEnd(result);snap('onDragEnd-return');requestAnimationFrame(()=>snap('first-frame'))}} onAddCard={()=>{}} onAddLane={()=>{}} onOpenAsPage={()=>{}} onOpenInPopup={()=>{}} onLaneColorChange={()=>{}} onMoveLane={()=>{}} onDeleteLane={()=>{}}/></div>}
function Shell(){const [visible,setVisible]=useState(true);window.visibility=setVisible;return visible?<App/>:null}createRoot(document.getElementById('root')).render(<ToastProvider><Shell/></ToastProvider>);
window.startFrames=()=>{let n=0;function frame(){snap('frame');if(++n<70)requestAnimationFrame(frame)}requestAnimationFrame(frame)};
`
await build({
  stdin: { contents: renderer, loader: 'tsx', resolveDir: root },
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'esnext',
  jsx: 'automatic',
  define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"production"' },
  loader: { '.woff': 'file', '.woff2': 'file', '.ttf': 'file', '.png': 'file' },
  outfile: join(dir, 'renderer.js'),
  alias: { '@renderer': root + '/src/renderer', '@shared': root + '/src/shared' }
})
execFileSync(
  join(root, 'node_modules/.bin/tailwindcss'),
  ['-i', join(root, 'src/renderer/shared/design/css/index.css'), '-o', join(dir, 'design.css')],
  { stdio: 'pipe' }
)
await writeFile(
  join(dir, 'index.html'),
  '<html><head><link rel="stylesheet" href="design.css"></head><body><div id="root"></div><script type="module" src="renderer.js"></script></body></html>'
)
await writeFile(
  join(dir, 'main.cjs'),
  `
const {app,BrowserWindow}=require('electron');const fs=require('fs');app.setPath('userData',${JSON.stringify(join(dir, 'profile'))});
setTimeout(()=>app.exit(2),15000);
app.whenReady().then(async()=>{const w=new BrowserWindow({show:process.platform==='linux',width:700,height:750,webPreferences:{contextIsolation:false,backgroundThrottling:false}});w.webContents.on('render-process-gone',()=>app.exit(1));w.webContents.on('console-message',event=>{if(event.level==='error'&&!event.message.startsWith('[kanban]')){console.error(event.message);app.exit(1)}});await w.loadFile(${JSON.stringify(join(dir, 'index.html'))});const wait=ms=>new Promise(r=>setTimeout(r,ms));await wait(500);
await w.webContents.executeJavaScript('document.querySelector("[data-rfd-drag-handle-draggable-id=card]").focus()');
const key=keyCode=>{w.webContents.sendInputEvent({type:'keyDown',keyCode});w.webContents.sendInputEvent({type:'keyUp',keyCode})};
if(${JSON.stringify(variant)}==='scroll')await w.webContents.executeJavaScript('document.querySelector(".overflow-x-auto").scrollLeft=80');
const scrollBefore=await w.webContents.executeJavaScript('document.querySelector(".overflow-x-auto").scrollLeft');
if(${JSON.stringify(mode)}==='mouse'){
const pos=await w.webContents.executeJavaScript('(()=>{const h=document.querySelector("[data-rfd-drag-handle-draggable-id=card]").getBoundingClientRect();const d=[...document.querySelectorAll("[data-rfd-droppable-id]")].find(e=>e.getAttribute("data-rfd-droppable-id")==="lane:Two").getBoundingClientRect();return {x:Math.round(h.x+h.width/2),y:Math.round(h.y+h.height/2),dx:Math.round(d.x+d.width/2),dy:${variant === 'outside' ? '700' : 'Math.round(d.y+25)'}}})()');
w.webContents.sendInputEvent({type:'mouseMove',x:pos.x,y:pos.y});w.webContents.sendInputEvent({type:'mouseDown',x:pos.x,y:pos.y,button:'left',clickCount:1});await wait(50);w.webContents.sendInputEvent({type:'mouseMove',x:pos.x+12,y:pos.y+8});await wait(150);w.webContents.sendInputEvent({type:'mouseMove',x:pos.dx,y:pos.dy});await wait(250);await w.webContents.executeJavaScript('window.startFrames()');w.webContents.sendInputEvent({type:'mouseUp',x:pos.dx,y:pos.dy,button:'left',clickCount:1});await wait(1300);
}else{key('Space');await wait(200);if(${JSON.stringify(variant)}!=='same')key(${JSON.stringify(variant === 'reorder' ? 'Down' : 'Right')});if(${JSON.stringify(variant)}==='no-value')key('Right');await wait(300);await w.webContents.executeJavaScript('window.startFrames()');key(${JSON.stringify(variant === 'cancel' ? 'Escape' : 'Space')});await wait(500);}
const assert=require('node:assert/strict');const trace=await w.webContents.executeJavaScript('window.trace');fs.writeFileSync(${JSON.stringify(join(dir, 'trace.json'))},JSON.stringify(trace,null,2));
const get=code=>w.webContents.executeJavaScript(code);const target=${JSON.stringify(variant === 'no-value' ? 'lane:__uncategorized__' : variant === 'reorder' ? 'lane:One' : 'lane:Two')};
if(${JSON.stringify(['cancel', 'same', 'outside'].includes(variant))}){assert.equal(await get('window.calls'),0)}else{
assert.ok(trace.some(e=>e.event==='onDragEnd'&&e.destination),'Valid drop required');
const first=trace.find(e=>e.event==='first-frame');assert.equal(first?.lane,target,'First drop frame must show destination');
const end=trace.find(e=>e.event==='onDragEnd');assert.ok(trace.filter(e=>e.event==='dom'&&e.t>end.t).every(e=>e.lane===target),'Card must never remount in source after drop');
assert.equal(await get('window.calls'),1);assert.equal(await get('document.querySelectorAll("[data-rfd-draggable-id=card]").length'),1);
if(${JSON.stringify(variant)}==='reorder')assert.equal(await get('document.querySelector("[data-rfd-droppable-id] [data-rfd-draggable-id]").getAttribute("data-rfd-draggable-id")'),'sibling');
const before=await get('window.syncs');await get('window.external()');await wait(80);assert.equal(await get('window.syncs'),before,'Watcher must remain suspended during save');
if(${JSON.stringify(variant)}==='unmount'){await get('window.visibility(false)');await wait(80)}
await get('window.settle('+JSON.stringify(${JSON.stringify(variant)})+')');await wait(250);
if(${JSON.stringify(variant)}==='unmount'){await get('window.visibility(true)');await wait(100)}
const expected=${JSON.stringify(['failure', 'throw'].includes(variant) ? 'lane:One' : variant === 'no-value' ? 'lane:__uncategorized__' : variant === 'reorder' ? 'lane:One' : 'lane:Two')};
assert.equal(await get('document.querySelector("[data-rfd-draggable-id=card]").closest("[data-rfd-droppable-id]").getAttribute("data-rfd-droppable-id")'),expected);
assert.ok(await get('window.syncs')>before,'Deferred watcher must resume');
}
if(${JSON.stringify(mode)}==='mouse')assert.equal(await get('document.querySelector(".overflow-x-auto").scrollLeft'),scrollBefore,'Mouse drop must preserve horizontal scroll');
const offsets=await get('Array.from(document.querySelectorAll("[data-rfd-droppable-id] [data-rfd-draggable-id]")).map(e=>({offset:e.getBoundingClientRect().left-e.closest("[data-rfd-droppable-id]").getBoundingClientRect().left,transform:getComputedStyle(e).transform}))');
assert.ok(offsets.every(e=>Math.abs(e.offset)<1&&e.transform==='none'),'Cards must align with lanes without stale transforms');
const before=await get('window.syncs');await get('window.external()');await wait(100);assert.ok(await get('window.syncs')>before,'Watcher remains usable');
if(${JSON.stringify(variant)}==='roundtrip'){
await get('document.querySelector("[data-rfd-drag-handle-draggable-id=card]").focus();window.trace=[]');key('Space');await wait(100);key('Left');await wait(200);key('Space');await wait(350);
assert.equal(await get('window.trace.find(e=>e.event==="first-frame").lane'),'lane:One');await get('window.settle("success")');await wait(150);assert.equal(await get('window.calls'),2);
}
console.log(JSON.stringify({scenario:${JSON.stringify(variant)},mode:${JSON.stringify(mode)},passed:true,evidence:${JSON.stringify(dir)}}));
app.exit(0)}).catch(e=>{console.error(e);app.exit(1)});
`
)
const child = spawn(require('electron'), [join(dir, 'main.cjs')], {
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '' }
})
child.on('exit', (code) => {
  process.exitCode = code ?? 1
})
