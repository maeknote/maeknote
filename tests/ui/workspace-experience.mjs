import { build } from 'esbuild'
import { spawn, execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { loadTs } from '../lib/loadTs.mjs'
const root = process.cwd()
const folder = await mkdtemp(join(tmpdir(), 'maek-workspace-ui-'))
const { withPreviewActivity } = await loadTs('src/main/preview/customPages/activity.ts')
const html = withPreviewActivity(
  `<html><head></head><body><input id="draft"><script>let count=0;setInterval(()=>count++,30);addEventListener('message',event=>{if(event.data?.type==='set')document.querySelector('input').value=event.data.value;if(event.data?.type==='snapshot')parent.postMessage({type:'fixture-state',value:document.querySelector('input').value,count},'*')})</script></body></html>`
)
const renderer = `
import React,{useState} from 'react';import {LayoutProvider} from '${root}/src/renderer/context';import {createRoot} from 'react-dom/client';
import {RetainedPreviewLayer,SplitPaneLayout} from '${root}/src/renderer/features/editor/Editor';
import {DesignStudio} from '${root}/src/renderer/features/design-studio';
import {useTabStore} from '${root}/src/renderer/features/editor/stores/tabStore';
import {applyPaneDrop} from '${root}/src/renderer/features/editor/services/paneDropService';
import {resolvePaneDrop} from '${root}/src/renderer/features/editor/utils/paneDrop';
import {presetTree} from '${root}/src/shared/layoutTree';
import {splitFrontmatter} from '${root}/src/renderer/features/editor/utils/frontmatter';
import {ToastProvider} from '${root}/src/renderer/shared/components';
window.metrics={reads:[],unmounts:[],states:[]};
window.api={getAppSettings:async()=>({success:true,settings:{}}),setAppSettings:async()=>({success:true}),readPreviewSource:async(path)=>{window.metrics.reads.push(path);return {success:true,filePath:path,format:'html',rendererKind:'html',bytes:new ArrayBuffer(0),size:0,mime:'text/html',htmlPage:{mountId:path,pageUrl:${JSON.stringify('data:text/html,' + encodeURIComponent(html))},page:path,scope:'',mode:'free',granted:false,writable:false}}},customPageState:async()=>({success:true,state:{granted:false,pending:null}}),customPageUnmount:async(id)=>window.metrics.unmounts.push(id),onCustomPagePermission:()=>()=>{},onCustomPageGrant:()=>()=>{}};
for(const name of ['a.html','b.html','never.html'])useTabStore.getState().openTab('/w/'+name,name,'w',{...splitFrontmatter(''),viewKind:'preview',previewFormat:'html'},false);
addEventListener('message',event=>{if(event.data?.type==='fixture-state')window.metrics.states.push(event.data)});
function Fixture(){const tabs=useTabStore(state=>state.tabs);const [id,setId]=useState('/w/a.html');const [real,setReal]=useState(false);const realPanes=useTabStore(state=>state.splitPanes);const layout=useTabStore(state=>state.splitLayout)??'single';const realTree=useTabStore(state=>state.splitTree);window.fixture={real:()=>setReal(true),store:useTabStore,applyPaneDrop,resolvePaneDrop,show:setId,layout:(value)=>useTabStore.getState().setSplitLayout(value),close:(id)=>useTabStore.getState().closeTab(id),add:(name)=>useTabStore.getState().openTab('/w/'+name,name,'w',{...splitFrontmatter(''),viewKind:'preview',previewFormat:'html'},false)};const tab=tabs.find(tab=>tab.id===id);const count=layout==='grid-2x2'?4:layout.endsWith('-3')?3:layout==='single'?1:2;const panes=real?realPanes.map(pane=>({pane,tab:tabs.find(tab=>tab.id===pane.activeTabId)??null})):Array.from({length:count},(_,index)=>({pane:{id:index===0?'pane-main':'pane-'+(index+1),tabIds:index===0?tabs.map(tab=>tab.id):[],activeTabId:index===0?id:null},tab:index===0?tab:null}));const handlers={onUpdate:()=>{},onSave:()=>{},onRename:async()=>{},onOpenExisting:()=>{}};return <LayoutProvider><ToastProvider><div id="editor-content-area" style={{position:'relative',height:500,display:'flex',flexDirection:'column'}}><SplitPaneLayout tree={real?realTree:presetTree(layout,panes.map(item=>item.pane.id))} panes={panes} activePaneId="pane-main" {...handlers}/><RetainedPreviewLayer panes={panes} tabs={tabs} {...handlers}/></div></ToastProvider></LayoutProvider>};
function App(){const [studio,setStudio]=useState(false);return <><button id="mode" onClick={()=>setStudio(!studio)}>Mode</button><div hidden={studio}><Fixture/></div><div hidden={!studio}><DesignStudio/></div></>};createRoot(document.getElementById('root')).render(<App/>);
`
await build({
  stdin: { contents: renderer, loader: 'tsx', resolveDir: root },
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'esnext',
  jsx: 'automatic',
  define: {
    'import.meta.env': '{}',
    'import.meta.glob': '__emptyGlob',
    'process.env.NODE_ENV': '"development"'
  },
  banner: { js: 'const __emptyGlob=()=>({});' },
  plugins: [
    {
      name: 'url-assets',
      setup(build) {
        build.onResolve({ filter: /\?url$/ }, (args) => ({
          path: args.path,
          namespace: 'fixture-url'
        }))
        build.onLoad({ filter: /.*/, namespace: 'fixture-url' }, () => ({
          contents: 'export default ""',
          loader: 'js'
        }))
      }
    }
  ],
  loader: { '.woff': 'file', '.woff2': 'file', '.ttf': 'file', '.png': 'file' },
  outfile: join(folder, 'renderer.js'),
  alias: { '@renderer': root + '/src/renderer', '@shared': root + '/src/shared' }
})
await writeFile(
  join(folder, 'index.html'),
  '<!doctype html><html><head><link rel="stylesheet" href="renderer.css"><link rel="stylesheet" href="design.css"></head><body style="margin:0"><div id="root"></div><script type="module" src="renderer.js"></script></body></html>'
)
execFileSync(
  join(root, 'node_modules/.bin/tailwindcss'),
  ['-i', join(root, 'src/renderer/shared/design/css/index.css'), '-o', join(folder, 'design.css')],
  { stdio: 'pipe' }
)
const main = `const {app,BrowserWindow}=require('electron');const {writeFile}=require('fs/promises');app.setPath('userData',${JSON.stringify(join(folder, 'profile'))});setTimeout(()=>app.exit(1),25000);app.whenReady().then(async()=>{const win=new BrowserWindow({show:process.platform==='linux',width:1200,height:900});win.webContents.on('console-message',(_event,_level,message)=>console.log(message));await win.loadFile(${JSON.stringify(join(folder, 'index.html'))});await new Promise(resolve=>setTimeout(resolve,700));const result=await win.webContents.executeJavaScript(\`(async()=>{
const checks=[];const wait=(ms=150)=>new Promise(resolve=>setTimeout(resolve,ms));const assert=(value,name)=>{if(!value)throw new Error(name);checks.push(name)};
const frame=()=>[...document.querySelectorAll('iframe')].find(frame=>frame.closest('[aria-hidden]')?.getAttribute('aria-hidden')==='false');
assert(window.metrics.reads.join()==='/w/a.html','Only first visited preview mounts');frame().contentWindow.postMessage({type:'set',value:'Preserved draft'},'*');frame().contentWindow.postMessage({type:'snapshot'},'*');await wait();const before=window.metrics.states.at(-1);assert(before.value==='Preserved draft','HTML input set');
window.fixture.show('/w/b.html');await wait();const first=document.querySelector('iframe[title="a.html"]');assert(first&&first.closest('[aria-hidden]').inert,'Inactive preview retained and inert');first.contentWindow.postMessage({type:'snapshot'},'*');await wait();const paused=window.metrics.states.at(-1);await wait(200);first.contentWindow.postMessage({type:'snapshot'},'*');await wait();assert(window.metrics.states.at(-1).count===paused.count,'Hidden HTML recurring timer pauses');
window.fixture.show('/w/a.html');await wait();assert(frame()===first,'HTML iframe identity survives tab round trip');frame().contentWindow.postMessage({type:'snapshot'},'*');await wait();assert(window.metrics.states.at(-1).value==='Preserved draft','HTML input survives round trip');assert(window.metrics.states.at(-1).count>paused.count,'Reactivated HTML timer resumes');assert(!window.metrics.reads.includes('/w/never.html'),'Unvisited preview remains lazy');for(const [layout,count] of [['columns-2',2],['columns-3',3],['rows-2',2],['rows-3',3],['grid-2x2',4],['single',1]]){window.fixture.layout(layout);await wait();assert(document.querySelectorAll('[data-preview-slot]').length===count,'Split layout renders '+layout);assert(frame()===first,'Iframe survives layout '+layout);for(const slot of [...document.querySelectorAll('[data-preview-slot]')].slice(1)){const button=[...slot.querySelectorAll('button')].find(button=>button.textContent.includes('Open Existing Note'));const paneRect=slot.getBoundingClientRect();const buttonRect=button.getBoundingClientRect();assert(Math.abs(buttonRect.left+buttonRect.width/2-paneRect.left-paneRect.width/2)<1,'Empty pane action is centered in '+layout);const empty=button.parentElement.parentElement;const top=empty.firstElementChild.getBoundingClientRect().top;const bottom=empty.lastElementChild.getBoundingClientRect().bottom;assert(Math.abs((top+bottom)/2-paneRect.top-paneRect.height/2)<1,'Empty pane content is vertically centered in '+layout)}}window.fixture.close('/w/b.html');await wait(1200);assert(!document.querySelector('iframe[title="b.html"]')&&window.metrics.unmounts.includes('/w/b.html'),'Closing preview releases iframe and page mount');
for(let index=0;index<9;index++){window.fixture.add('extra'+index+'.html');window.fixture.show('/w/extra'+index+'.html');await wait(50)}assert(document.querySelectorAll('iframe').length===8,'Retained runtime count is bounded to eight');await wait(1100);assert(window.metrics.unmounts.includes('/w/a.html'),'LRU eviction releases old page mount');
window.fixture.real();await wait();const store=window.fixture.store;store.getState().setSplitLayout('columns-2');await wait();store.getState().openInPane(store.getState().splitPanes[1].id,'/w/extra7.html');await wait();
const runtime=document.querySelector('iframe[title="extra8.html"]'),runtimeKey=runtime.closest('[data-retained-preview]').dataset.retainedPreview;runtime.contentWindow.postMessage({type:'set',value:'Swap draft'},'*');await wait();
const separator=document.querySelector('#editor-content-area [role=separator]');separator.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));await wait();const dimensions=[...document.querySelectorAll('[data-preview-slot]')].map(slot=>slot.getBoundingClientRect().width),readCount=window.metrics.reads.length;
const current=store.getState().viewGroups.find(v=>v.id===store.getState().activeViewGroupId),origin=current.panes.find(p=>p.activeTabId==='/w/extra8.html'),destination=current.panes.find(p=>p.id!==origin.id),source={kind:'pane',paneId:origin.id,documentId:origin.activeTabId,name:'extra8.html'};
assert((await window.fixture.applyPaneDrop({view:current,source,hoveredId:destination.id,preview:window.fixture.resolvePaneDrop(current,source,destination.id)})).status==='applied','HTML pane swap applies');await wait();
assert(document.querySelector('iframe[title="extra8.html"]')===runtime,'Pane swap preserves actual iframe identity');assert(runtime.closest('[data-retained-preview]').dataset.retainedPreview===runtimeKey,'Pane and session runtime key survives swap');assert(window.metrics.reads.length===readCount,'Swap does not reload either HTML source');runtime.contentWindow.postMessage({type:'snapshot'},'*');await wait();assert(window.metrics.states.at(-1).value==='Swap draft','HTML unsaved input survives pane swap');assert([...document.querySelectorAll('[data-preview-slot]')].every((slot,index)=>Math.abs(slot.getBoundingClientRect().width-dimensions[index])<1),'Pane swap preserves physical size ratios');
document.querySelector('#mode').click();await wait();assert(document.body.textContent.includes('Design Studio'),'Studio mounts with actual shared components');document.querySelector('#studio-tab-experiments').click();await wait();const input=document.querySelector('input[aria-label="Example note title"]');const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(input,'Retained studio draft');input.dispatchEvent(new Event('input',{bubbles:true}));await wait();const handle=document.querySelector('[data-move-id="note"]');handle.focus();handle.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));await wait(300);const layout=JSON.parse(localStorage.getItem('maek:design-studio:experiments:v1'));assert(layout.positions.note.x===8,'Experiment handle keyboard movement persists layout');
const viewport=document.querySelector('#studio-experiments .studio-viewport');const beforeZoom=JSON.parse(viewport.dataset.camera);const rect=viewport.getBoundingClientRect();viewport.dispatchEvent(new WheelEvent('wheel',{deltaY:-50,ctrlKey:true,clientX:rect.left+100,clientY:rect.top+100,bubbles:true,cancelable:true}));await wait();assert(JSON.parse(viewport.dataset.camera).scale>beforeZoom.scale,'Canvas pointer zoom works');document.querySelector('#studio-tab-gallery').click();await wait();document.querySelector('#studio-tab-experiments').click();await wait();assert(input.value==='Retained studio draft','Studio tab switching preserves input');
const menuButton=[...document.querySelectorAll('#studio-gallery button')].find(button=>button.textContent==='Open menu');document.querySelector('#studio-tab-gallery').click();await wait();menuButton.click();await wait();const menu=document.querySelector('[role="menu"]');assert(menu&&!menu.closest('.studio-world'),'Menu portals outside transformed canvas');document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await wait();
const opener=[...document.querySelectorAll('#studio-gallery button')].find(button=>button.textContent==='Confirm example');opener.focus();opener.click();await wait();assert(!!document.querySelector('[role=dialog]'),'Shared dialog portals outside canvas');[...document.querySelectorAll('[role=dialog] button')].find(button=>button.textContent==='Cancel').click();await wait();assert(document.activeElement===opener,'Dialog restores focus to studio opener');
Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('Clipboard unavailable')}}});document.querySelector('#studio-tab-experiments').click();await wait();[...document.querySelectorAll('#studio-experiments button')].find(button=>button.textContent==='NoteCard / Default').click();await wait();assert(document.querySelector('input[aria-label="Example name to copy"]').value==='NoteCard / Default','Clipboard failure exposes exact selectable name');const nativeSet=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw new Error('Quota exceeded')};handle.focus();handle.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));await wait(350);assert(document.querySelector('#studio-experiments [role=status]').textContent.includes('Storage is unavailable'),'Storage quota failure preserves session and shows notice');Storage.prototype.setItem=nativeSet;
return checks})()\`);await writeFile(${JSON.stringify(join(folder, 'studio.png'))},(await win.webContents.capturePage()).toPNG());console.log(JSON.stringify({checks:result,folder:${JSON.stringify(folder)}}));app.exit(0)}).catch(error=>{console.error(error);app.exit(1)});`
await writeFile(join(folder, 'main.cjs'), main)
const electron = createRequire(import.meta.url)('electron')
const child = spawn(electron, [join(folder, 'main.cjs')], {
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '' }
})
child.on('exit', (code) => {
  process.exitCode = code ?? 1
})
console.log('UI evidence: ' + folder)
