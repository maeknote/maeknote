// Force overlapping tree lifetimes rather than relying on timing a sidebar click.
import { build } from 'esbuild'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import electron from 'electron'
const directory = await mkdtemp(join(tmpdir(), 'maek-sidebar-dnd-'))
try {
  await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'jsx',
      contents: `
import React from 'react';import{createRoot}from'react-dom/client';import{flushSync}from'react-dom';
import{Tree}from'react-arborist';import{createDragDropManager}from'dnd-core';import{HTML5Backend}from'react-dnd-html5-backend';
import{getTreeDndManager}from'./src/renderer/features/explorer/utils/treeDndManager';
import{ViewErrorBoundary}from'./src/renderer/shared/components/ViewErrorBoundary';
window.api={recordDiagnostic:()=>{}};
window.probe=async()=>{
 const manager=getTreeDndManager(),root=createRoot(document.getElementById('root'));
 const tree=key=><Tree key={key} dndManager={manager} width={400} height={300} data={[{id:'a',name:'A'}]}/>;
 flushSync(()=>root.render(<><input id="draft" defaultValue="unsaved draft"/>{tree('old')}</>));
 let collision=false;const competing=createDragDropManager(HTML5Backend);
 try{competing.getBackend().setup()}catch(e){collision=e.message.includes('two HTML5 backends')}
 if(!collision)throw Error('Forced overlap did not exercise the original guard');
 for(let i=0;i<20;i++){
  flushSync(()=>root.render(<><input id="draft" defaultValue="unsaved draft"/>{tree('old')}{tree('new')}</>));
  flushSync(()=>root.render(<><input id="draft" defaultValue="unsaved draft"/>{tree('new')}</>));
 }
 if(manager!==getTreeDndManager())throw Error('Manager changed');
 function Fault(){throw Error('injected tree fault')}
 flushSync(()=>root.render(<><input id="draft" defaultValue="unsaved draft"/><ViewErrorBoundary resetKey="explorer" viewLabel="explorer" fallback={()=> <div id="local-error"/>}><Fault/></ViewErrorBoundary></>));
 if(!document.querySelector('#local-error')||document.querySelector('#draft').value!=='unsaved draft')throw Error('Fault escaped sidebar');
 flushSync(()=>root.unmount());
 if(window.__isReactDndBackendSetUp)throw Error('Backend registrations leaked');
 return true;
};`
    },
    bundle: true,
    jsx: 'automatic',
    outfile: join(directory, 'renderer.js'),
    define: { 'process.env.NODE_ENV': '"production"' },
    alias: { '@renderer': resolve('src/renderer'), '@shared': resolve('src/shared') }
  })
  await writeFile(
    join(directory, 'index.html'),
    '<div id="root"></div><script src="renderer.js"></script>'
  )
  await writeFile(
    join(directory, 'main.cjs'),
    `
const{app,BrowserWindow}=require('electron');app.setPath('userData',__dirname+'/profile');
app.whenReady().then(async()=>{try{app.dock?.hide();const w=new BrowserWindow({show:false});await w.loadFile(__dirname+'/index.html');await w.webContents.executeJavaScript('window.probe()');console.log('PASS: forced competing-backend guard, shared manager across overlapping tree lifetimes, local fault isolation, registration cleanup');app.exit(0)}catch(e){console.error(e);app.exit(1)}})
setTimeout(()=>app.exit(124),15000)`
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
