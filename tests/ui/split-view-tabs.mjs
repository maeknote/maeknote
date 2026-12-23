// Real tabs and pane hosts in an isolated Electron profile; no workspace files are opened.
import { build } from 'esbuild'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
import electron from 'electron'

const directory = await mkdtemp(join(tmpdir(), 'maek-view-tabs-'))
try {
  await build({
    stdin: {
      contents: `
import React from 'react'
import {createRoot} from 'react-dom/client'
import {Tree} from 'react-arborist'
import {FileNode} from './src/renderer/features/explorer/components/FileNode'
import {getTreeDndManager} from './src/renderer/features/explorer/utils/treeDndManager'
import {PaneDropLayer} from './src/renderer/features/editor/components/PaneDropLayer'
import {applyPaneDrop,paneDropFile} from './src/renderer/features/editor/services/paneDropService'
import {resolvePaneDrop} from './src/renderer/features/editor/utils/paneDrop'
import {registerEditBuffer} from './src/renderer/features/editor/services/editBuffers'
import {usePaneDragStore,endPaneDrag,beginPaneDrag} from './src/renderer/shared/stores/paneDragStore'
import {TabBar} from './src/renderer/features/editor/components/TabBar'
import {SplitPaneLayout} from './src/renderer/features/editor/Editor'
import {useTabStore} from './src/renderer/features/editor/stores/tabStore'
import {splitFrontmatter} from './src/renderer/features/editor/utils/frontmatter'
import {LayoutProvider} from '@renderer/context'
import {useWorkspaceStore} from '@renderer/features/explorer/stores/workspaceStore'
import {ToastContainer,ToastProvider} from '@renderer/shared/components'
const database={id:'records',folderPath:'Records',schema:[],views:[],updatedAt:1}
useWorkspaceStore.setState({rootPath:'/fixture',rawFiles:[{id:'Fresh.md',name:'Fresh.md',parent:null,isDir:false},{id:'Folder',name:'Folder',parent:null,isDir:true},{id:'Replacement.md',name:'Replacement.md',parent:null,isDir:false},{id:'/fixture/Records',name:'Records',parent:'/fixture',isDir:true},{id:'Extra.md',name:'Extra.md',parent:null,isDir:false}],databases:[database]})
window.api = {getAppSettings:async()=>({success:true,settings:{}}),setAppSettings:async()=>({success:true}),getFileViewKind:async()=>({success:true,viewKind:'unsupported'}),onDatabaseSyncProgress:()=>()=>{},onDatabaseRowsChanged:()=>()=>{},databaseGetRows:async()=>({success:true,rows:[]}),databaseSync:async()=>({success:true,rows:[]}),databaseGetAll:async()=>({success:true,databases:[database]})}
function open(id) { const parsed=splitFrontmatter(''); useTabStore.getState().openTab(id,id,'',{...parsed,viewKind:'unsupported',previewFormat:null,diskFileContent:'',diskBaseline:null},false) }
open('Brief.md'); useTabStore.getState().setSplitLayout('columns-2')
const first=useTabStore.getState().activeViewGroupId
open('Research.pdf'); const single=useTabStore.getState().activeViewGroupId
open('Replacement.md'); const replacement=useTabStore.getState().activeViewGroupId
useTabStore.getState().activateViewGroup(first); useTabStore.getState().openInPane(useTabStore.getState().splitPanes[1].id,'Research.pdf')
useTabStore.getState().setActivePane(useTabStore.getState().splitPanes[0].id)
useTabStore.getState().createSplitView('columns-3'); const third=useTabStore.getState().activeViewGroupId
window.fixture={first,single,third,replacement,store:useTabStore,splitFrontmatter,applyPaneDrop,resolvePaneDrop,paneDropFile,registerEditBuffer,workspace:useWorkspaceStore,drag:usePaneDragStore,endPaneDrag,beginPaneDrag}
function App(){ const state=useTabStore(); return <LayoutProvider><ToastProvider>
<ToastContainer/>
<TabBar isLeftCollapsed={false} toggleLeft={()=>{}}/>
<div style={{position:"absolute",left:0,top:40}}><Tree dndManager={getTreeDndManager()} data={useWorkspaceStore.getState().rawFiles.map(file=>({...file,children:undefined}))} width={180} height={500} rowHeight={28} children={FileNode}/></div>
<div id="editor-content-area" style={{position:"relative",marginLeft:180,height:500,display:'flex',flexDirection:'column'}}><SplitPaneLayout tree={state.splitTree} panes={state.splitPanes.map(pane=>({pane,tab:state.tabs.find(t=>t.id===pane.activeTabId)??null}))} activePaneId={state.activePaneId} onUpdate={()=>{}} onSave={()=>{}} onRename={async()=>{}} onOpenExisting={()=>{}}/><PaneDropLayer/></div>
</ToastProvider></LayoutProvider> }
createRoot(document.getElementById('root')).render(<App/>);
`,
      loader: 'jsx',
      resolveDir: process.cwd()
    },
    bundle: true,
    outfile: join(directory, 'renderer.js'),
    jsx: 'automatic',
    loader: { '.woff': 'file', '.woff2': 'file', '.ttf': 'file', '.png': 'file' },
    alias: { '@renderer': resolve('src/renderer'), '@shared': resolve('src/shared') },
    define: {
      'process.env.NODE_ENV': '"production"',
      'import.meta.env': '{}',
      'import.meta.glob': '__emptyGlob'
    },
    banner: { js: 'const __emptyGlob=()=>({});' },
    plugins: [
      {
        name: 'url-assets',
        setup(builder) {
          builder.onResolve({ filter: /\?url$/ }, (args) => ({
            path: args.path,
            namespace: 'fixture-url'
          }))
          builder.onLoad({ filter: /.*/, namespace: 'fixture-url' }, () => ({
            contents: 'export default ""',
            loader: 'js'
          }))
        }
      }
    ]
  })
  execFileSync(
    resolve('node_modules/.bin/tailwindcss'),
    [
      '-i',
      resolve('src/renderer/shared/design/css/index.css'),
      '-o',
      join(directory, 'design.css')
    ],
    { stdio: 'pipe' }
  )
  await writeFile(
    join(directory, 'index.html'),
    '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="renderer.css"><link rel="stylesheet" href="design.css"><div id="root"></div><script src="renderer.js"></script>'
  )
  await writeFile(
    join(directory, 'main.cjs'),
    `
const {app,BrowserWindow}=require('electron');const {writeFile}=require('node:fs/promises');const assert=require('node:assert/strict');
app.setPath('userData', ${JSON.stringify(join(directory, 'profile'))});
setTimeout(()=>{console.error('UI test timed out');app.exit(1)},60000);
app.whenReady().then(async()=>{const win=new BrowserWindow({show:process.platform==='linux',width:1000,height:600});try{
const rendererErrors=[];win.webContents.on('console-message',event=>{if(event.level==='error'){rendererErrors.push(event.message);console.error(event.message)}});
await win.loadFile(${JSON.stringify(join(directory, 'index.html'))});
const run=fn=>win.webContents.executeJavaScript('('+fn.toString()+')()');
const pause=()=>new Promise(r=>setTimeout(r,50));
for(let i=0;i<100;i++){if(await run(()=>document.querySelectorAll('[role=tab]').length===4))break;await pause()}
assert.equal(await run(()=>document.querySelectorAll('[role=tab]').length),4);
assert.equal(await run(()=>document.querySelector('[data-tab-id="'+window.fixture.single+'"] svg:not(button svg)')!==null),false);
assert.equal(await run(()=>document.querySelector('[data-tab-id="'+window.fixture.first+'"] .lucide-columns-2')!==null),true);
await run(()=>document.querySelector('[data-tab-id="'+window.fixture.first+'"]').click());await pause();
assert.equal(await run(()=>window.fixture.store.getState().splitLayout),'columns-2');
assert.deepEqual(await run(()=>window.fixture.store.getState().splitPanes.map(p=>p.activeTabId)),['Brief.md','Research.pdf']);
// Change Note lives in each pane's actions menu.
const paneActions=async(index)=>{await win.webContents.executeJavaScript('window.__paneIndex='+index);await run(()=>[...document.querySelectorAll('button')].filter(e=>e.getAttribute('aria-label')==='Pane actions')[window.__paneIndex].click());await pause()};
const hasChangeNote=()=>run(()=>[...document.querySelectorAll('button')].some(e=>e.textContent==='Change Note…'));
const changeNote=async(index)=>{await paneActions(index);await run(()=>[...document.querySelectorAll('button')].find(e=>e.textContent==='Change Note…').click());await pause()};
// Focus the isolated window so Chromium emits native focus events.
win.show();win.focus();win.webContents.focus();await pause();
// Session cleanup must work even when the source never delivers a dragend.
const insertionCount=()=>run(()=>document.querySelectorAll('.bg-maek-red.rounded-full.self-center').length);
const hoverBar=()=>run(()=>{const target=document.querySelector('[data-tab-bar-item]'),r=target.getBoundingClientRect();target.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:window.fixture.barData,clientX:r.left+4,clientY:r.top+r.height/2}))});
for(const cancel of ['escape','blur']){
await run(()=>{window.fixture.barData=new DataTransfer();document.querySelector('[data-tab-id="'+window.fixture.replacement+'"]').dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:window.fixture.barData}))});await pause();
await hoverBar();await pause();assert.equal(await insertionCount(),1,'Insertion hint is visible before cancel');
if(cancel==='escape'){
await run(()=>{const tab=document.querySelector('[data-tab-bar-item]');tab.dispatchEvent(new DragEvent('dragleave',{bubbles:true,relatedTarget:tab.querySelector('[role=tab]')}))});await pause();
assert.equal(await insertionCount(),1,'Moving inside the tab bar preserves the hint');
await run(()=>document.querySelector('[data-tab-bar-item]').dispatchEvent(new DragEvent('dragleave',{bubbles:true,relatedTarget:document.querySelector('#editor-content-area')})));await pause();
assert.equal(await insertionCount(),0,'Leaving the tab bar clears the hint');
await hoverBar();await pause();assert.equal(await insertionCount(),1,'Returning to the tab bar restores the hint');
}
if(cancel==='escape')await run(()=>window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
else await run(()=>window.dispatchEvent(new Event('blur')));
await pause();assert.equal(await run(()=>window.fixture.drag.getState().session),null,'Cancel ends the shared drag session');
assert.equal(await insertionCount(),0,'Cancel clears the tab bar hint without dragend');
await hoverBar();await pause();assert.equal(await insertionCount(),0,'Cancelled source cannot revive the hint');
}
// A pane drop removes the source tab and can bypass both dragleave and dragend.
await run(()=>{window.fixture.beforeDrop=window.fixture.store.getState();window.fixture.barData=new DataTransfer();document.querySelector('[data-tab-id="'+window.fixture.replacement+'"]').dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:window.fixture.barData}))});await pause();
await hoverBar();await pause();assert.equal(await insertionCount(),1);
await run(()=>{const target=document.querySelectorAll('.pane-drop-receiver')[1],r=target.getBoundingClientRect();target.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:window.fixture.barData,clientX:r.left+r.width/2,clientY:r.bottom-8}))});await pause();await pause();
assert.equal(await run(()=>window.fixture.store.getState().viewGroups.some(v=>v.id===window.fixture.replacement)),false,'Pane drop removes its source tab');
assert.equal(await run(()=>window.fixture.drag.getState().session),null);
assert.equal(await insertionCount(),0,'Source removal clears the insertion hint without dragend');
await hoverBar();await pause();assert.equal(await insertionCount(),0,'Removed source cannot revive the hint');
await run(()=>window.fixture.store.setState(window.fixture.beforeDrop));await pause();
// The actual tab X uses the banner's policy for deleted files.
for(const mode of ['clean','cancel','discard']){
await win.webContents.executeJavaScript('window.fixture.closeMode='+JSON.stringify(mode));
await run(()=>{const f=window.fixture,s=f.store;f.beforeClose=s.getState();f.originalConfirm=window.confirm;f.confirmations=[];window.confirm=message=>{f.confirmations.push(message);return f.closeMode==='discard'};s.getState().openTab('Deleted.md','Deleted.md','',{...f.splitFrontmatter('original'),viewKind:'editor',previewFormat:null},false);f.deletedView=s.getState().activeViewGroupId;const tab=s.getState().tabs.find(t=>t.id==='Deleted.md');if(f.closeMode!=='clean')s.getState().updateBodyContent(tab.id,'draft');s.getState().setTabSaveState(tab.sessionId,{status:'conflict',conflict:'deleted',message:'File deleted'});s.getState().activateViewGroup(f.beforeClose.activeViewGroupId)});await pause();
assert.equal(await run(()=>document.querySelector('[data-tab-id="'+window.fixture.deletedView+'"] .line-through')!==null),true,'Deleted tab has a strikethrough');
await run(()=>document.querySelector('[data-tab-id="'+window.fixture.deletedView+'"] [aria-label="Close tab"]').click());await pause();await pause();
assert.equal(await run(()=>window.fixture.store.getState().viewGroups.some(v=>v.id===window.fixture.deletedView)),mode==='cancel','Deleted tab X respects '+mode);
assert.deepEqual(await run(()=>window.fixture.confirmations),mode==='clean'?[]:['Close without saving your edits?']);
assert.equal(await run(()=>document.querySelectorAll('[role="alert"][aria-live="assertive"]').length),0,'Closing or cancelling a deleted tab does not report a save failure');
await run(()=>{window.confirm=window.fixture.originalConfirm;window.fixture.store.setState(window.fixture.beforeClose)});await pause();
}
// File tabs always navigate, even after focusing a destination pane.
await run(()=>document.querySelectorAll('[data-preview-slot] input[aria-label="File name"]')[1].focus());await pause();
await run(()=>document.querySelector('[data-tab-id="'+window.fixture.replacement+'"]').click());await pause();
assert.equal(await run(()=>window.fixture.store.getState().activeViewGroupId),await run(()=>window.fixture.replacement));
assert.equal(await run(()=>window.fixture.store.getState().splitLayout),'single');
await paneActions(0);assert.equal(await hasChangeNote(),false,'Single view has no Change Note');await run(()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));await pause();
await run(()=>document.querySelector('[data-tab-id="'+window.fixture.first+'"]').click());await pause();
assert.deepEqual(await run(()=>window.fixture.store.getState().splitPanes.map(p=>p.activeTabId)),['Brief.md','Research.pdf']);
// The pane's explicit action opens a picker and replaces only that pane.
assert.equal(await run(()=>document.querySelectorAll('[aria-label="Pane actions"]').length),2);
await changeNote(1);
assert.ok(await run(()=>!!document.querySelector('[aria-label="Search files"]')));
await run(()=>[...document.querySelectorAll('[role=option]')].find(e=>e.textContent.includes('Replacement')).click());await pause();
assert.equal(await run(()=>window.fixture.store.getState().activeViewGroupId),await run(()=>window.fixture.first));
assert.deepEqual(await run(()=>window.fixture.store.getState().splitPanes.map(p=>p.activeTabId)),['Brief.md','Replacement.md']);
// A cancelled picker leaves the composition intact.
await changeNote(0);
await run(()=>document.querySelector('[aria-label="Close"]').click());await pause();
assert.deepEqual(await run(()=>window.fixture.store.getState().splitPanes.map(p=>p.activeTabId)),['Brief.md','Replacement.md']);
// Database folders use the same explicit destination instead of navigating away.
await changeNote(0);
await run(()=>[...document.querySelectorAll('[role=option]')].find(e=>e.textContent.includes('Records')).click());await pause();
assert.equal(await run(()=>window.fixture.store.getState().activeViewGroupId),await run(()=>window.fixture.first));
assert.deepEqual(await run(()=>window.fixture.store.getState().splitPanes.map(p=>p.activeTabId)),['/fixture/Records','Replacement.md']);
assert.equal(await run(()=>window.fixture.store.getState().tabs.find(t=>t.id==='/fixture/Records').viewKind),'database');
// Keyboard tab selection also navigates, without editing the composition.
await run(()=>document.querySelector('[data-tab-id="'+window.fixture.single+'"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));await pause();
assert.equal(await run(()=>window.fixture.store.getState().activeViewGroupId),await run(()=>window.fixture.single));
await run(()=>document.querySelector('[data-tab-id="'+window.fixture.first+'"]').click());await pause();
assert.deepEqual(await run(()=>window.fixture.store.getState().splitPanes.map(p=>p.activeTabId)),['/fixture/Records','Replacement.md']);
// Capture the real feedback component without leaving a native OS drag loop open.
for(const theme of ['light','dark']){
await run(()=>{window.fixture.previewData=new DataTransfer();const state=window.fixture.store.getState();window.fixture.beginPaneDrag(window.fixture.previewData,{kind:'pane',paneId:state.splitPanes[0].id,documentId:state.splitPanes[0].activeTabId,name:'Records'})});
await win.webContents.executeJavaScript('document.documentElement.dataset.theme='+JSON.stringify(theme));await pause();await pause();
await run(()=>{const receiver=document.querySelector('.pane-drop-receiver'),rect=document.querySelectorAll('[data-preview-slot]')[1].getBoundingClientRect();receiver.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:window.fixture.previewData,clientX:rect.left+rect.width/2,clientY:rect.top+rect.height/2}))});await pause();
await writeFile('/tmp/maek-pane-drag-'+theme+'.png',(await win.webContents.capturePage()).toPNG());await run(()=>window.fixture.endPaneDrag());await pause();
}
await run(()=>{document.documentElement.dataset.theme='light'});
// Native Chromium drag through the real Explorer row, backend, grip and drop layer.
const d=win.webContents.debugger;d.attach('1.3');await d.sendCommand('Input.setInterceptDrags',{enabled:true});


let intercepted;d.on('message',(_,method,params)=>{if(method==='Input.dragIntercepted')intercepted=params.data});
async function nativeDrag(sourceSelector,targetIndex,{cancel=false,label,at='center',alt=false,shot}={}){
console.log('Native',sourceSelector,at,alt,cancel);intercepted=null;
await d.sendCommand('Input.setInterceptDrags',{enabled:true});
const points=await win.webContents.executeJavaScript('('+((selector,index,at)=>{const s=(selector.startsWith('text:')?[...document.querySelectorAll('[data-file-node]')].find(e=>e.textContent.includes(selector.slice(5))):document.querySelector(selector)).getBoundingClientRect(),t=document.querySelectorAll('[data-preview-slot]')[index].getBoundingClientRect();const x=at==='left'?t.left+8:at==='right'?t.right-8:t.left+t.width/2,y=at==='top'?t.top+40:at==='bottom'?t.bottom-8:t.top+t.height/2;return {sx:s.left+s.width/2,sy:s.top+s.height/2,tx:x,ty:y}}).toString()+')('+JSON.stringify(sourceSelector)+','+targetIndex+','+JSON.stringify(at)+')');
const {sx,sy,tx,ty}=points;
await d.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',x:sx,y:sy});await d.sendCommand('Input.dispatchMouseEvent',{type:'mousePressed',x:sx,y:sy,button:'left',clickCount:1});
for(let i=1;i<=8&&!intercepted;i++){await d.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',x:sx+(tx-sx)*i/8,y:sy+(ty-sy)*i/8,button:'left',buttons:1});await pause()}
assert.ok(intercepted,'Native drag must start '+sourceSelector);
const modifiers=alt?(process.platform==='darwin'?1:2):0;
await d.sendCommand('Input.dispatchDragEvent',{type:'dragEnter',x:tx,y:ty,data:intercepted,modifiers});await d.sendCommand('Input.dispatchDragEvent',{type:'dragOver',x:tx,y:ty,data:intercepted,modifiers});await pause();await pause();
if(label){const card=await win.webContents.executeJavaScript('document.querySelector(".pane-drop-card")?.textContent??"(no card)"');assert.ok(card.includes(label),'Card shows '+label+', got '+card)}
assert.equal(await win.webContents.executeJavaScript('!!document.querySelector(".pane-drop-ghost")'),false,'No pointer ghost');
if(shot)await writeFile('/tmp/maek-pane-drag-'+shot+'.png',(await win.webContents.capturePage()).toPNG());
if(cancel){await d.sendCommand('Input.dispatchDragEvent',{type:'dragCancel',x:tx,y:ty,data:intercepted});await d.sendCommand('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await d.sendCommand('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})}
else {await d.sendCommand('Input.dispatchDragEvent',{type:'drop',x:tx,y:ty,data:intercepted,modifiers});}
await d.sendCommand('Input.dispatchMouseEvent',{type:'mouseReleased',x:tx,y:ty,button:'left',clickCount:1});await pause();await pause();
}
// Put a real iframe under the target; only the temporary drop receiver can receive it.
await run(()=>{const frame=document.createElement('iframe');frame.srcdoc='<button>iframe content</button>';frame.style.cssText='position:absolute;inset:40px 0 0;width:100%;height:80%;';document.querySelectorAll('[data-preview-slot]')[1].style.position='relative';document.querySelectorAll('[data-preview-slot]')[1].append(frame)});
await nativeDrag('[data-file-node]',1,{label:'Replace note'});
assert.deepEqual(await run(()=>window.fixture.store.getState().splitPanes.map(p=>p.activeTabId)),['/fixture/Records','Fresh.md']);
assert.equal(await run(()=>!!document.querySelector('.pane-drop-receiver')),false);
await run(()=>{document.documentElement.dataset.theme='dark';document.documentElement.style.setProperty('--color-maek-red','#3E6BC0')});
const idsBefore=await run(()=>window.fixture.store.getState().splitPanes.map(p=>p.id));
await nativeDrag('[aria-label="Move or swap this pane"]',1,{label:'Swap panes'});
assert.deepEqual(await run(()=>window.fixture.store.getState().splitPanes.map(p=>p.activeTabId)),['Fresh.md','/fixture/Records']);
assert.deepEqual(await run(()=>window.fixture.store.getState().splitPanes.map(p=>p.id)),idsBefore.toReversed());
console.log('Native gestures complete');
// Keyboard menu has exactly the same semantics and preserves document identities.
await run(()=>document.querySelector('[aria-label="Move or swap this pane"]').click());await pause();
await run(()=>[...document.querySelectorAll('[role=menuitem]')].find(e=>e.textContent==='Swap with Pane 2').click());await pause();
assert.deepEqual(await run(()=>window.fixture.store.getState().splitPanes.map(p=>p.activeTabId)),['/fixture/Records','Fresh.md']);
// Free split: real tab, file and grip drags onto pane edges.
const shape=()=>run(()=>{const s=window.fixture.store.getState();const name=t=>t.type==='pane'?(s.splitPanes.find(p=>p.id===t.paneId)?.activeTabId??'-'):t.direction+'('+t.children.map(name).join(',')+')';return name(s.splitTree)});
await run(()=>{document.documentElement.dataset.theme='light';document.documentElement.style.removeProperty('--color-maek-red')});
await nativeDrag('[data-tab-id="'+(await run(()=>window.fixture.replacement))+'"]',1,{at:'bottom',label:'Split down',shot:'edge-light'});
assert.equal(await shape(),'row(/fixture/Records,column(Fresh.md,Replacement.md))');
assert.equal(await run(()=>window.fixture.store.getState().viewGroups.some(v=>v.id===window.fixture.replacement)),false,'Moved tab leaves the bar');
assert.equal(await run(()=>document.querySelectorAll('.bg-maek-red.rounded-full.self-center').length),0,'Tab bar clears the insertion indicator after its source tab leaves');
assert.equal(await run(()=>document.querySelector('[data-tab-id="'+window.fixture.first+'"] .lucide-layout-panel-left')!==null),true,'Custom shape icon');
assert.equal(await run(()=>document.activeElement?.closest('[data-preview-slot]')?.dataset.previewSlot===window.fixture.store.getState().activePaneId),true,'New pane focused');
await run(()=>{document.documentElement.dataset.theme='dark'});
await nativeDrag('[data-tab-id="'+(await run(()=>window.fixture.single))+'"]',0,{at:'left',alt:true,label:'Split left',shot:'edge-dark'});
assert.equal(await shape(),'row(Research.pdf,/fixture/Records,column(Fresh.md,Replacement.md))');
assert.equal(await run(()=>window.fixture.store.getState().viewGroups.some(v=>v.id===window.fixture.single)),true,'Option keeps the tab');
await nativeDrag('text:Extra.md',1,{at:'top',label:'Up to 4 panes in a split',shot:'edge-refused'});
assert.equal(await shape(),'row(Research.pdf,/fixture/Records,column(Fresh.md,Replacement.md))','Refused drop changes nothing');
await nativeDrag('[aria-label="Move or swap this pane"]',3,{at:'bottom',label:'Move down'});
assert.equal(await shape(),'row(/fixture/Records,column(Fresh.md,Replacement.md,Research.pdf))','Grip moves even at four panes');
// Reduced motion: hovering between zones starts no animation.
await d.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
await run(()=>{window.fixture.previewData=new DataTransfer();window.fixture.beginPaneDrag(window.fixture.previewData,{kind:'files',ids:['Folder'],name:'Folder'})});await pause();
const motion=await run(()=>{const r=document.querySelector('.pane-drop-receiver').getBoundingClientRect();const over=(x,y)=>document.querySelector('.pane-drop-receiver').dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:window.fixture.previewData,clientX:x,clientY:y}));over(r.left+r.width/2,r.top+r.height/2);return new Promise(done=>requestAnimationFrame(()=>{over(r.left+4,r.top+r.height/2);requestAnimationFrame(()=>done(document.getAnimations().length))}))});
assert.equal(motion,0,'No animations with reduced motion');
await run(()=>window.fixture.endPaneDrag());await pause();
const beforeCancel=await shape();
await nativeDrag('[aria-label="Move or swap this pane"]',1,{cancel:true,label:'Swap panes'});
assert.equal(await shape(),beforeCancel,'Cancelled drag changes nothing');
assert.equal(await run(()=>!!document.querySelector('.pane-drop-receiver')),false);
await run(()=>window.fixture.endPaneDrag());await pause();
await d.sendCommand('Emulation.setEmulatedMedia',{features:[]});
assert.equal(await run(()=>!!document.querySelector('.pane-drop-target')),false,'No overlay after cancel');
// Separate All restores single tabs in reading order.
await run(()=>window.fixture.store.getState().separateView(window.fixture.first));await pause();
assert.equal(await run(()=>window.fixture.store.getState().splitPanes.length),1);
await run(()=>{const s=window.fixture.store;s.getState().activateViewGroup(window.fixture.first);s.getState().setSplitLayout('columns-2');const pane=s.getState().splitPanes.find(p=>p.activeTabId!=='Fresh.md');if(!s.getState().splitPanes.some(p=>p.activeTabId==='Fresh.md'))s.getState().openInPane(pane.id,'Fresh.md')});await pause();
assert.equal(await run(()=>window.fixture.store.getState().viewGroups.filter(v=>v.panes.length===1).length>=4),true,'Separate All made single tabs');
// Test the actual application service: pending buffers, failures, stale reads, and all layouts.
console.log('Service matrix');
await run(async()=>{
 const f=window.fixture,s=f.store;const check=(value,message)=>{if(!value)throw Error(message)};
 async function drop(source,target){const view=s.getState().viewGroups.find(v=>v.id===s.getState().activeViewGroupId);return f.applyPaneDrop({view,source,hoveredId:target,preview:f.resolvePaneDrop(view,source,target,f.paneDropFile(source))})}
 for(const layout of ['columns-2','columns-3','rows-2','rows-3','grid-2x2']){
  s.getState().setSplitLayout(layout);await new Promise(r=>setTimeout(r,75));
  const before=s.getState(),sourcePane=before.splitPanes.find(p=>p.activeTabId),target=before.splitPanes.find(p=>!p.activeTabId)??before.splitPanes.find(p=>p.id!==sourcePane.id);
  const source={kind:'pane',paneId:sourcePane.id,documentId:sourcePane.activeTabId,name:'Note'};
  const expected=before.splitPanes.map(p=>p.id===sourcePane.id?target.id:p.id===target.id?sourcePane.id:p.id);
  const result=await drop(source,target.id);check(result.status==='applied','Apply '+layout);
  check(JSON.stringify(s.getState().splitPanes.map(p=>p.id))===JSON.stringify(expected),'Whole panes move '+layout);
  check(s.getState().splitLayout===layout,'Layout preserved');const sizes=t=>t.type==='pane'?[]:[t.sizes,...t.children.map(sizes)];check(JSON.stringify(sizes(s.getState().splitTree))===JSON.stringify(sizes(before.splitTree)),'Sizes preserved');
 }
 const view=()=>s.getState().viewGroups.find(v=>v.id===s.getState().activeViewGroupId);
 const before=view(),p=before.panes.find(p=>p.activeTabId),other=before.panes.find(t=>t.id!==p.id);
 const source={kind:'pane',paneId:p.id,documentId:p.activeTabId,name:'Note'};
 check((await drop(source,p.id)).status==='cancelled','Same pane is no-op');check(view()===before,'No mutation');
 check((await drop({kind:'files',ids:['Fresh.md','Replacement.md'],name:'Many'},other.id)).status==='cancelled','Multiple rejected');
 check((await drop({kind:'view',name:'View'},other.id)).status==='cancelled','View rejected');
 check((await drop({kind:'files',ids:['Folder'],name:'Folder'},other.id)).status==='cancelled','Folder rejected');
 const document=s.getState().tabs.find(t=>t.id===p.activeTabId);
 let unregister=f.registerEditBuffer(document.sessionId,{hasPending:()=>true,flush:()=>{throw Error('Invalid draft')},discard:()=>{}});
 check((await drop(source,other.id)).status==='failed','Invalid pending buffer fails');check(view()===before,'Failed drop preserves view');unregister();
 let pending=true;unregister=f.registerEditBuffer(document.sessionId,{hasPending:()=>pending,flush:()=>{pending=false;s.getState().applyDocumentUpdate(state=>({tabs:state.tabs.map(t=>t.id===document.id?{...t,bodyContent:'latest draft'}:t)}))},discard:()=>{}});
 check((await drop(source,other.id)).status==='applied','Flush then apply');unregister();
 check(s.getState().tabs.find(t=>t.id===document.id).bodyContent==='latest draft','Draft retained');
 const file={id:'Unread.md',name:'Unread.md',parent:null,isDir:false};f.workspace.setState({rawFiles:[...f.workspace.getState().rawFiles,file]});
 const oldRead=window.api.getFileViewKind;window.api.getFileViewKind=async()=>({success:false,error:'Missing'});
 const unchanged=view();check((await drop({kind:'files',ids:[file.id],name:file.name},unchanged.panes[0].id)).status==='failed','Failed read reported');check(view()===unchanged,'Failed read preserves view');
 const focusFile={kind:'files',ids:['Fresh.md'],name:'Fresh.md'},visible=view().panes.find(p=>p.activeTabId==='Fresh.md');
 check((await drop(focusFile,view().panes.find(p=>p.id!==visible.id).id)).status==='applied','Existing document focuses');check(s.getState().activePaneId===visible.id,'Actual existing pane focused');
 let release;window.api.getFileViewKind=()=>new Promise(r=>release=r);
 const target=view().panes[0].id,waiting=drop({kind:'files',ids:[file.id],name:file.name},target);await new Promise(r=>setTimeout(r,0));
 const duplicate=await drop(source,target);check(duplicate.status==='cancelled','Duplicate locked');
 const originView=s.getState().activeViewGroupId;s.getState().activateViewGroup(f.single);s.getState().activateViewGroup(originView);release({success:true,viewKind:'unsupported'});
 check((await waiting).status==='cancelled','Stale read cancelled even after returning to the original view');window.api.getFileViewKind=oldRead;
 // A pending drop must release its invisible receiver immediately on navigation.
 let slowRelease;window.api.getFileViewKind=()=>new Promise(r=>slowRelease=r);
 const slowData=new DataTransfer();f.beginPaneDrag(slowData,{kind:'files',ids:[file.id],name:file.name});await new Promise(r=>setTimeout(r,50));
 const receiver=window.document.querySelector('.pane-drop-receiver'),bounds=receiver.getBoundingClientRect();window.document.addEventListener('drop',event=>event.stopPropagation(),{once:true});receiver.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:slowData,clientX:bounds.left+bounds.width/2,clientY:bounds.top+bounds.height/2}));await new Promise(r=>setTimeout(r,0));
 check(f.drag.getState().applying,'Drop is pending');s.getState().activateViewGroup(f.single);await new Promise(r=>setTimeout(r,50));check(!window.document.querySelector('.pane-drop-receiver'),'Navigation releases pending receiver');
 slowRelease({success:true,viewKind:'unsupported'});await new Promise(r=>setTimeout(r,50));check(!f.drag.getState().applying,'Pending lock released');window.api.getFileViewKind=oldRead;

});
assert.deepEqual(rendererErrors,[],'Renderer must not report uncaught errors');
console.log('PASS: native file and grip drops over iframe; preview labels; swap identity; Escape cleanup; keyboard menu; all layouts; draft validation; stale and duplicate drops');
console.log('PASS: tabs consistently navigate; explicit pane actions replace notes and databases, and Cancel preserves the split');app.exit(0)
}catch(error){console.error(error);app.exit(1)}})
`
  )
  const status = await new Promise((resolveExit, reject) => {
    const child = spawn(electron, [join(directory, 'main.cjs')], {
      stdio: 'inherit',
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '' }
    })
    child.on('error', reject)
    child.on('exit', (code) => resolveExit(code ?? 1))
  })
  if (status) process.exitCode = status
} finally {
  await rm(directory, { recursive: true, force: true })
}
