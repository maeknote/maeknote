// Chromium's native drag pipeline, including the existing Arborist HTML5 backend.
import { build } from 'esbuild'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import electron from 'electron'
const directory = await mkdtemp(join(tmpdir(), 'maek-pane-native-'))
try {
  await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'jsx',
      contents: `
import React from 'react';import{createRoot}from'react-dom/client';import{Tree}from'react-arborist';
import{getTreeDndManager}from'./src/renderer/features/explorer/utils/treeDndManager';
import{beginPaneDrag,endPaneDrag,isPaneDrag,usePaneDragStore}from'./src/renderer/shared/stores/paneDragStore';
window.events=[];
function Row({node,style,dragHandle}){return <div ref={dragHandle} style={style} onDragStartCapture={e=>{beginPaneDrag(e.dataTransfer,{kind:'files',ids:[node.id],name:node.data.name});window.events.push('start')}} onDragEndCapture={()=>{endPaneDrag();window.events.push('end')}}>{node.data.name}</div>}
function App(){const session=usePaneDragStore(s=>s.session);return <><Tree dndManager={getTreeDndManager()} width={250} height={300} data={[{id:'note',name:'Native note'}]} children={Row}/><iframe title="Preview" srcDoc="<button>Real iframe</button>" style={{position:'absolute',left:300,top:0,width:350,height:300}}/>{session&&<div id="receiver" style={{position:'absolute',left:300,top:0,width:350,height:300,zIndex:2}} onDragOver={e=>{if(isPaneDrag(e.dataTransfer)){e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy';window.events.push('over')}}} onDrop={e=>{e.preventDefault();window.events.push(isPaneDrag(e.dataTransfer)?'drop':'bad');endPaneDrag()}}/>}</>}
createRoot(document.getElementById('root')).render(<App/>);`
    },
    bundle: true,
    jsx: 'automatic',
    outfile: join(directory, 'renderer.js'),
    define: { 'process.env.NODE_ENV': '"production"' },
    alias: { '@renderer': resolve('src/renderer') }
  })
  await writeFile(
    join(directory, 'index.html'),
    '<div id="root"></div><script src="renderer.js"></script>'
  )
  await writeFile(
    join(directory, 'main.cjs'),
    `
const {app,BrowserWindow}=require('electron');app.setPath('userData',__dirname+'/profile');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
app.whenReady().then(async()=>{try{
const w=new BrowserWindow({show:true,width:800,height:500});await w.loadFile(__dirname+'/index.html');w.focus();await delay(300);
const d=w.webContents.debugger;d.attach('1.3');await d.sendCommand('Input.setInterceptDrags',{enabled:true});
let intercepted;d.on('message',(_,method,params)=>{if(method==='Input.dragIntercepted')intercepted=params.data});
await d.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',x:60,y:22});
await d.sendCommand('Input.dispatchMouseEvent',{type:'mousePressed',x:60,y:22,button:'left',clickCount:1});
for(const x of [75,100,180,340,450]){await d.sendCommand('Input.dispatchMouseEvent',{type:'mouseMoved',x,y:22,button:'left',buttons:1});await delay(60)}
if(!intercepted)throw Error('Native Chromium drag was not intercepted');
await d.sendCommand('Input.dispatchDragEvent',{type:'dragEnter',x:450,y:100,data:intercepted});
await d.sendCommand('Input.dispatchDragEvent',{type:'dragOver',x:450,y:100,data:intercepted});await delay(80);
await d.sendCommand('Input.dispatchDragEvent',{type:'drop',x:450,y:100,data:intercepted});
await d.sendCommand('Input.dispatchMouseEvent',{type:'mouseReleased',x:450,y:100,button:'left',clickCount:1});await delay(150);
const events=await w.webContents.executeJavaScript('window.events');if(!events.includes('drop')||events.includes('bad'))throw Error(JSON.stringify(events));
console.log('PASS: native Arborist drag, typed payload, iframe receiver, drop and cleanup',JSON.stringify(events));app.exit(0)
}catch(e){console.error(e);app.exit(1)}});setTimeout(()=>app.exit(124),20000);`
  )
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const code = await new Promise((done, reject) => {
    const child = spawn(electron, [join(directory, 'main.cjs')], { env, stdio: 'inherit' })
    child.on('error', reject)
    child.on('exit', done)
  })
  if (code !== 0) process.exitCode = 1
} finally {
  await rm(directory, { recursive: true, force: true })
}
