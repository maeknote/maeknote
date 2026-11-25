// Real renderer controls with an isolated in-memory IPC boundary; no workspace is opened.
import { createRequire } from 'node:module'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawn } from 'node:child_process'
const root = process.cwd()
const require = createRequire(join(root, 'package.json'))
const { build } = require('esbuild')
const dir = await mkdtemp(join(tmpdir(), 'maek-design-controls-'))
const renderer = `
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {ToastProvider,Button,ConfirmDialog} from '@renderer/shared/components';
import {DatabaseTableView} from '@renderer/features/database/DatabaseTableView';
import {DatabaseKanbanView} from '@renderer/features/database/DatabaseKanbanView';
import {DatabaseCalendarView} from '@renderer/features/database/DatabaseCalendarView';
import {DatabaseTimelineView} from '@renderer/features/database/DatabaseTimelineView';
import {KanbanCardFieldEditor} from '@renderer/features/database/kanban/KanbanCardFieldEditor';
import {useWorkspaceStore} from '@renderer/features/explorer/stores/workspaceStore';
import {primeDatabaseRows} from '@renderer/features/database/hooks/useDatabaseView';
import {useEditor,EditorContent} from '@tiptap/react';import StarterKit from '@tiptap/starter-kit';
import {MathBlock} from '@renderer/features/editor/extensions/math-block';
import {MathInline} from '@renderer/features/editor/extensions/math-inline';
import {MaekCodeBlock} from '@renderer/features/editor/extensions/code-block';
import '@renderer/features/editor/styles/editor.css';
const date=d=>{const t=new Date();t.setDate(t.getDate()+d);return [t.getFullYear(),String(t.getMonth()+1).padStart(2,'0'),String(t.getDate()).padStart(2,'0')].join('-')};
const schema=[{id:'status',name:'Status',type:'select',options:['One','Two'],order:0},{id:'period',name:'Period',type:'date-range',order:1},{id:'tags',name:'Tags',type:'multi-select',options:['Alpha','Beta'],order:2}];
let rows=[{id:'short',databaseId:'db',fileName:'Short schedule with a long title.md',yamlData:{Status:'One',Period:{start:date(0),end:date(0)},Tags:['Alpha']},sortOrder:0,fileHash:'1'},{id:'long',databaseId:'db',fileName:'Long schedule.md',yamlData:{Status:'Two',Period:{start:date(1),end:date(4)}},sortOrder:1,fileHash:'2'}];
let meta={id:'db',folderPath:'Records',schema,updatedAt:1};window.writes=[];window.failSave=false;
window.api={onDatabaseRowsChanged:()=>()=>{},onDatabaseSyncProgress:()=>()=>{},databaseGetRows:async()=>({success:true,rows}),databaseSync:async()=>({success:true,rows}),databaseGetAll:async()=>({success:true,databases:[meta]}),databaseUpdateView:async(_root,_db,_view,patch)=>{meta={...meta,viewConfig:patch.viewConfig};return {success:true,database:meta}},databaseUpdateCell:async(_root,_db,id,column,value)=>{window.writes.push({id,column,value});if(window.failSave)return {success:false,error:'Injected failure'};const row={...rows.find(r=>r.id===id)};row.yamlData={...row.yamlData,[column]:value};rows=rows.map(r=>r.id===id?row:r);return {success:true,row}},databaseAddRow:async(_root,_db,values)=>{window.writes.push({add:values});return {success:false,error:'Fixture does not create files'}}};
useWorkspaceStore.setState({rootPath:'/fixture',databases:[meta]});primeDatabaseRows('/fixture','db',rows);
function Editor(){const editor=useEditor({extensions:[StarterKit.configure({codeBlock:false}),MathBlock,MathInline,MaekCodeBlock],content:{type:'doc',content:[{type:'mathBlock',attrs:{latex:'E=mc^2',startInEditMode:true}},{type:'paragraph',content:[{type:'mathInline',attrs:{latex:'x^2'}}]},{type:'codeBlock',attrs:{language:'javascript'},content:[{type:'text',text:'const answer = 42;'}]}]}});window.editor=editor;return <EditorContent editor={editor}/>}
function App(){const [mode,setMode]=useState('table');const [dialog,setDialog]=useState(false);const [busy,setBusy]=useState(false);window.showView=setMode;window.setBusy=setBusy;
return <><div id="actions"><Button id="dialog-open" size="sm" onClick={()=>setDialog(true)}>Confirm example</Button><Button id="outline" variant="outline" size="compact">Secondary action</Button><Button disabled size="compact">Disabled</Button><button id="field-anchor" className="database-toolbar-button" onClick={()=>setMode('field')}>Edit tags</button></div>
<div id="view" key={mode}>{mode==='table'?<DatabaseTableView databaseFolderPath="/fixture/Records"/>:mode==='kanban'?<DatabaseKanbanView databaseFolderPath="/fixture/Records"/>:mode==='calendar'?<DatabaseCalendarView databaseFolderPath="/fixture/Records"/>:mode==='timeline'?<DatabaseTimelineView databaseFolderPath="/fixture/Records"/>:mode==='editor'?<Editor/>:<KanbanCardFieldEditor column={schema[2]} value={['Alpha']} anchorRef={{current:document.getElementById('field-anchor')}} onCommit={async value=>{window.draft=value;return false}} onClose={()=>setMode('table')}/>}</div>
<ConfirmDialog open={dialog} title="Delete example?" description="Isolated test confirmation" confirmLabel="Delete" busy={busy} onCancel={()=>setDialog(false)} onConfirm={()=>setBusy(true)}/></>}
createRoot(document.getElementById('root')).render(<ToastProvider><App/></ToastProvider>);
`
await build({
  stdin: { contents: renderer, resolveDir: root, loader: 'tsx' },
  bundle: true,
  jsx: 'automatic',
  format: 'esm',
  outfile: join(dir, 'renderer.js'),
  alias: { '@renderer': join(root, 'src/renderer'), '@shared': join(root, 'src/shared') },
  loader: { '.woff': 'file', '.woff2': 'file', '.ttf': 'file', '.png': 'file' },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }
})
execFileSync(
  join(root, 'node_modules/.bin/tailwindcss'),
  ['-i', join(root, 'src/renderer/shared/design/css/index.css'), '-o', join(dir, 'design.css')],
  { stdio: 'pipe' }
)
await writeFile(
  join(dir, 'index.html'),
  `<!doctype html><link rel="stylesheet" href="design.css"><link rel="stylesheet" href="renderer.css"><style>body{background:var(--color-paper-white);color:var(--color-neutral-ink)}#actions{display:flex;gap:8px;padding:8px}#view{height:660px;min-width:0}.ProseMirror{padding:24px}</style><div id="root"></div><script type="module" src="renderer.js"></script>`
)
await writeFile(
  join(dir, 'main.cjs'),
  `
const {app,BrowserWindow}=require('electron');const assert=require('node:assert/strict');const fs=require('node:fs/promises');
app.whenReady().then(async()=>{const win=new BrowserWindow({show:false,width:1000,height:760});
const run=fn=>win.webContents.executeJavaScript('('+fn.toString()+')()');
const pause=()=>new Promise(r=>setTimeout(r,180));
const wait=async fn=>{for(let i=0;i<80;i++){if(await run(fn))return;await new Promise(r=>setTimeout(r,40))}throw Error('Timed out: '+fn.toString())};
const shot=async name=>fs.writeFile(${JSON.stringify(dir)}+'/'+name+'.png',(await win.webContents.capturePage()).toPNG());
win.webContents.on('console-message',e=>{if(e.level==='error')console.error(e.message)});
try{await win.loadFile(${JSON.stringify(join(dir, 'index.html'))});await wait(()=>!!document.querySelector('#view table tbody tr'));
for(const theme of ['light','dark']){
 await run(new Function('document.documentElement.dataset.theme='+JSON.stringify(theme)));await pause();
 await run(()=>document.querySelector('#view [aria-label="Open in new tab"]').focus());await pause();
 assert.equal(await run(()=>getComputedStyle(document.activeElement.closest('[class~="group/title"]').querySelector(':scope > div:last-child')).opacity),'1','Title actions reveal on focus');
 await shot('table-'+theme);
}
// The real async field editor must preserve the changed draft after a rejected save.
await run(()=>window.showView('field'));await wait(()=>!!document.querySelector('fieldset input[type=checkbox]'));
await run(()=>document.querySelectorAll('fieldset input[type=checkbox]')[1].click());
await run(()=>[...document.querySelectorAll('fieldset button')].find(b=>b.textContent.trim()==='Save').click());
await wait(()=>!!document.querySelector('[role=alert]'));
assert.deepEqual(await run(()=>window.draft),['Alpha','Beta']);assert.equal(await run(()=>document.querySelectorAll('fieldset input[type=checkbox]')[1].checked),true);assert.equal(await run(()=>document.querySelector('fieldset').disabled),false);
await run(()=>[...document.querySelectorAll('fieldset button')].find(b=>b.textContent.trim()==='Cancel').click());
await wait(()=>!!document.querySelector('#view table'));
await run(()=>window.showView('kanban'));await wait(()=>!!document.querySelector('[data-rfd-draggable-id="short"]'));
await run(()=>document.querySelector('[data-rfd-draggable-id="short"] [aria-label="Open in new tab"]').focus());await pause();
assert.equal(await run(()=>getComputedStyle(document.activeElement.closest('.title-cell-action-btn').parentElement.parentElement).opacity),'1');await shot('kanban-dark');
await run(()=>window.showView('calendar'));await wait(()=>!!document.querySelector('[aria-label="Next month"]'));
const month=await run(()=>document.querySelector('#view h2').textContent);await run(()=>document.querySelector('[aria-label="Next month"]').click());await pause();assert.notEqual(await run(()=>document.querySelector('#view h2').textContent),month);
await run(()=>[...document.querySelectorAll('#view button')].find(b=>b.textContent.trim()==='Today').click());await pause();
const calendar=await run(()=>{const b=document.querySelector('[aria-label="Add row"]');b.focus();const header=b.parentElement.getBoundingClientRect();const week=b.parentElement.parentElement.parentElement;const overlay=week.querySelector('.pointer-events-none');return {button:b.getBoundingClientRect().height,headerBottom:header.bottom,eventsTop:overlay.getBoundingClientRect().top,focused:document.activeElement===b}});await pause();
assert.equal(calendar.button,28);assert.ok(calendar.eventsTop>=calendar.headerBottom-1,'Day actions must not overlap events');assert.ok(calendar.focused);assert.equal(await run(()=>getComputedStyle(document.querySelector('[aria-label="Add row"]')).opacity),'1');await shot('calendar-dark');
// Exercise the actual HTML drag/drop path with a real DataTransfer.
await run(()=>{const bar=document.querySelector('#view [draggable=true][role=button]');const dt=new DataTransfer();bar.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:dt}));const target=[...document.querySelectorAll('[aria-label="Add row"]')].find(b=>b.parentElement.querySelector('span').textContent.trim()==='15').parentElement.parentElement;target.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt}));target.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));bar.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer:dt}))});
await wait(()=>window.writes.some(w=>w.column==='Period'));assert.ok((await run(()=>window.writes.find(w=>w.column==='Period').value.start)).endsWith('-15'));
await run(()=>window.showView('timeline'));await wait(()=>!!document.querySelector('[aria-label="Zoom in"]'));
await run(()=>document.querySelector('[aria-label="Zoom in"]').click());await pause();await run(()=>document.querySelector('[aria-label="Zoom out"]').click());await pause();
await run(()=>document.querySelector('[aria-label="Scroll to today"]').click());await pause();await shot('timeline-dark');
// Real pointer capture and date persistence for move and both resize handles.
async function dragTimeline(edge){
 const point=await run(()=>{const b=[...document.querySelectorAll('#view [role="button"][title]')].find(b=>b.title==='Long schedule');const target=b;target.scrollIntoView({block:'nearest',inline:'center'});const r=target.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),left:r.left,right:r.right}});
 if(edge)point.x=Math.round(edge==='start'?point.left+3:point.right-3);
 delete point.left;delete point.right;
 const count=await run(()=>window.writes.length);win.webContents.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});await pause();win.webContents.sendInputEvent({type:'mouseMove',x:point.x+24,y:point.y});await pause();win.webContents.sendInputEvent({type:'mouseUp',x:point.x+24,y:point.y,button:'left',clickCount:1});await pause();assert.ok(await run(new Function('return window.writes.length>'+count)),'Timeline '+(edge||'move')+' persists');
}
await dragTimeline(null);await dragTimeline('start');await dragTimeline('end');
win.setSize(420,760);await pause();await shot('timeline-narrow');assert.ok(await run(()=>{const b=document.querySelector('[aria-label="Zoom in"]');b.scrollIntoView({inline:'nearest'});return b.getBoundingClientRect().right<=innerWidth}),'Narrow toolbar can scroll to zoom');
win.setSize(1000,760);await run(()=>window.showView('editor'));await wait(()=>!!document.querySelector('.math-block-source'));
await run(()=>document.querySelector('.code-block-copy-btn').focus());await pause();assert.equal(await run(()=>getComputedStyle(document.activeElement).opacity),'1');
await run(()=>document.querySelector('.math-block-toggle').click());await pause();assert.equal(await run(()=>!!document.querySelector('.math-block-source')),false);
await run(()=>{const b=document.querySelector('[aria-label="Edit inline math"]');b.focus();b.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))});await wait(()=>!!document.querySelector('.math-inline-input'));await shot('editor-dark');
await run(()=>{const b=document.querySelector('#dialog-open');b.focus();b.click()});await wait(()=>!!document.querySelector('[role=dialog]'));
await run(()=>[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent.trim()==='Delete').click());await pause();assert.ok(await run(()=>[...document.querySelectorAll('[role=dialog] button')].every(b=>b.disabled)));
win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});await pause();assert.ok(await run(()=>!!document.querySelector('[role=dialog]')));
await run(()=>window.setBusy(false));await pause();await run(()=>[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent.trim()==='Cancel').click());await pause();assert.equal(await run(()=>!!document.querySelector('[role=dialog]')),false);assert.equal(await run(()=>document.activeElement.id),'dialog-open');
// Snapshot each actual view in both themes with a non-default key color.
for(const theme of ['light','dark']){
 await run(new Function('document.documentElement.dataset.theme='+JSON.stringify(theme)+';document.documentElement.style.setProperty("--color-maek-red","#3E6BC0")'));
 for(const mode of ['table','kanban','calendar','timeline']){
  await run(new Function('window.showView('+JSON.stringify(mode)+')'));await pause();await shot(mode+'-'+theme+'-blue');
 }
}
console.log('PASS: four views, focus reveal, draft failure, calendar drop, timeline move/resize, narrow toolbar, math controls, busy confirmation.');app.exit(0)
}catch(e){await shot('failure');console.error(e);app.exit(1)}});
`
)
console.log(`UI artifacts: ${dir}`)
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(
  require('electron'),
  [join(dir, 'main.cjs'), '--user-data-dir=' + join(dir, 'profile')],
  { stdio: 'inherit', env }
)
const timer = setTimeout(() => child.kill(), 60000)
child.on('exit', (code) => {
  clearTimeout(timer)
  process.exitCode = code ?? 1
})
