// Exercise real React zoom surfaces in an isolated Electron window.
import { build } from 'esbuild'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import electron from 'electron'

const directory = await mkdtemp(join(tmpdir(), 'maek-preview-zoom-'))
try {
  await build({
    stdin: {
      contents: `
import React, { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useAnchoredPreviewZoom } from './src/renderer/features/editor/components/preview/useAnchoredPreviewZoom'
import { DocumentViewer } from './src/renderer/features/editor/components/preview/DocumentViewer'
import { ImagePreviewPane } from './src/renderer/features/editor/components/preview/ImagePreviewPane'
import { SpreadsheetEditor } from './src/renderer/features/spreadsheet/SpreadsheetEditor'
window.api = { setPinchZoomEnabled: async () => {} }
function Surface({ id }) {
  const ref = useRef(null)
  const [scale, setScale] = useState(1)
  useAnchoredPreviewZoom({scrollContainerRef: ref, scale, setScale, clampScale: value => Math.min(8, Math.max(0.1, value))})
  return <div id={id} ref={ref} data-scale={scale} style={{width:300,height:200,overflow:'auto'}}><div style={{width:1000*scale,height:1000*scale}} /></div>
}
function PagedSurface() {
  const ref = useRef(null)
  const [scale, setScale] = useState(1)
  const zoomBy = useAnchoredPreviewZoom({scrollContainerRef: ref, scale, setScale, clampScale: value => Math.max(0.1, value)})
  return <div id="paged" style={{width:300,height:200}}><DocumentViewer scrollContainerRef={ref} zoom={{scale,onZoomIn:()=>zoomBy(1),onZoomOut:()=>zoomBy(-1)}}><div data-pdf-page="1" style={{width:200*scale,height:400*scale}} /></DocumentViewer></div>
}
const bytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="500"><rect width="1000" height="500" fill="red"/></svg>').buffer
const csv = new TextEncoder().encode(Array.from({length:1000}, (_,i)=>i+',value').join('\\n')).buffer
createRoot(document.getElementById('root')).render(<><PagedSurface/><Surface id="a"/><Surface id="b"/><div id="image" style={{height:300,width:500}}><ImagePreviewPane tab={{id:'zoom-test',name:'test.svg'}} source={{bytes,filePath:'test.svg',mime:'image/svg+xml'}}/></div><div id="csv" style={{height:300,width:500}}><SpreadsheetEditor tab={{id:"zoom.csv",name:"zoom.csv"}} source={{bytes:csv,size:csv.byteLength}}/></div></>)
`,
      resolveDir: process.cwd(),
      loader: 'jsx'
    },
    loader: { '.css': 'empty', '.png': 'dataurl' },
    bundle: true,
    outfile: join(directory, 'renderer.js'),
    jsx: 'automatic',
    alias: { '@renderer': resolve('src/renderer'), '@shared': resolve('src/shared') },
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }
  })
  const css = await readFile('src/renderer/features/spreadsheet/spreadsheet.css', 'utf8')
  await writeFile(
    join(directory, 'index.html'),
    '<!doctype html><meta charset="utf-8"><style>' +
      css +
      ' #paged>div{height:100%;display:flex;flex-direction:column} #paged>div>div:last-child{flex:1;min-height:0;overflow:auto;padding:20px;box-sizing:border-box} #paged>div>div:last-child>div.flex{display:flex;flex-direction:column;align-items:center} #paged .w-max{width:max-content} #paged .min-w-full{min-width:100%} #image>div{height:100%;display:flex;flex-direction:column} #image>div>div:last-child{flex:1;min-height:0;overflow:auto;padding:20px} #image>div>div:last-child>div{display:flex;align-items:center;justify-content:center;min-width:100%;width:max-content;min-height:100%}</style><div id="root"></div><script src="renderer.js"></script>'
  )
  await writeFile(
    join(directory, 'main.cjs'),
    `
const {app,BrowserWindow}=require('electron')
const assert=require('node:assert/strict')
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:1000,height:900})
 win.webContents.on('console-message', event => { if (event.level === 'error') console.error(event.message) })
 try {
  await win.loadFile(${JSON.stringify(join(directory, 'index.html'))})
  const run=fn=>win.webContents.executeJavaScript('('+fn.toString()+')()')
  const wait=async()=>{for(let i=0;i<100;i++){if(await run(()=>!!document.querySelector('#image img')?.naturalWidth))return;await new Promise(r=>setTimeout(r,20))}throw Error('render timeout')}
  await wait()
  // A real DocumentViewer must center narrow pages and expose both edges after zoom.
  assert.ok(await run(()=>{
    const c=document.querySelector('#paged>div>div:last-child')
    const p=c.querySelector('[data-pdf-page]').getBoundingClientRect()
    return Math.abs(p.left-c.getBoundingClientRect().left-(c.clientWidth-p.width)/2)<1
  }))
  await run(()=>document.querySelector('#paged [aria-label="Zoom in"]').click())
  await new Promise(r=>setTimeout(r,30))
  assert.ok(await run(()=>{
    const c=document.querySelector('#paged>div>div:last-child')
    const p=c.querySelector('[data-pdf-page]').getBoundingClientRect()
    return Math.abs(p.left+p.width/2-c.getBoundingClientRect().left-c.clientWidth/2)<1
  }))
  await run(()=>document.querySelector('#paged [aria-label="Zoom in"]').click())
  await new Promise(r=>setTimeout(r,30))
  assert.ok(await run(()=>{
    const c=document.querySelector('#paged>div>div:last-child')
    c.scrollLeft=0
    return c.querySelector('[data-pdf-page]').getBoundingClientRect().left>=c.getBoundingClientRect().left+19
  }))
  assert.ok(await run(()=>{
    const c=document.querySelector('#paged>div>div:last-child')
    c.scrollLeft=c.scrollWidth
    return c.querySelector('[data-pdf-page]').getBoundingClientRect().right<=c.getBoundingClientRect().left+c.clientWidth-19
  }))
  const pageAnchor=await run(()=>{
    const c=document.querySelector('#paged>div>div:last-child')
    c.scrollLeft=100
    const page=c.querySelector('[data-pdf-page]')
    const rect=page.getBoundingClientRect()
    const x=c.getBoundingClientRect().left+80
    const y=c.getBoundingClientRect().top+40
    const fraction=(x-rect.left)/rect.width
    page.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,metaKey:true,deltaY:-100,clientX:x,clientY:y}))
    return {x,fraction}
  })
  await new Promise(r=>setTimeout(r,30))
  const anchoredX=await win.webContents.executeJavaScript('(()=>{const r=document.querySelector("#paged [data-pdf-page]").getBoundingClientRect();return r.left+r.width*'+pageAnchor.fraction+'})()')
  assert.ok(Math.abs(anchoredX-pageAnchor.x)<1)
  const wheel=async(options)=>{await win.webContents.executeJavaScript('document.querySelector("#a").firstElementChild.dispatchEvent(new WheelEvent("wheel",'+JSON.stringify({bubbles:true,cancelable:true,clientX:100,clientY:100,deltaY:-40,...options})+'))');await new Promise(r=>setTimeout(r,30))}
  await wheel({})
  assert.equal(await run(()=>Number(document.querySelector('#a').dataset.scale)),1)
  await wheel({metaKey:true})
  assert.ok(await run(()=>Number(document.querySelector('#a').dataset.scale)>1))
  assert.equal(await run(()=>Number(document.querySelector('#b').dataset.scale)),1)
  await wheel({ctrlKey:true,deltaY:40})
  assert.ok(Math.abs(await run(()=>Number(document.querySelector('#a').dataset.scale))-1)<0.001)
  await run(()=>{const c=document.querySelector('#a');c.scrollTop=200;c.scrollLeft=200})
  await wheel({metaKey:true})
  assert.ok(await run(()=>document.querySelector('#a').scrollTop>200 && document.querySelector('#a').scrollLeft>200))
  const beforeStep=await run(()=>Number(document.querySelector('#a').dataset.scale))
  await wheel({metaKey:true,deltaY:-100})
  const afterStep=await run(()=>Number(document.querySelector('#a').dataset.scale))
  assert.ok(Math.abs(afterStep / beforeStep - 1.1)<0.001)
  for(let i=0;i<30;i++) await wheel({metaKey:true,deltaY:-100000})
  assert.equal(await run(()=>Number(document.querySelector('#a').dataset.scale)),8)
  for(let i=0;i<60;i++) await wheel({metaKey:true,deltaY:100000})
  assert.equal(await run(()=>Number(document.querySelector('#a').dataset.scale)),0.1)
  await run(()=>{
    const target=document.querySelector('#b').firstElementChild
    target.dispatchEvent(new Event('gesturestart',{bubbles:true,cancelable:true}))
    const event=new Event('gesturechange',{bubbles:true,cancelable:true})
    Object.assign(event,{scale:1.5,clientX:100,clientY:350})
    target.dispatchEvent(event)
  })
  await new Promise(r=>setTimeout(r,30))
  assert.equal(await run(()=>Number(document.querySelector('#b').dataset.scale)),1.5)
  await run(()=>[...document.querySelectorAll('#image button')].find(b=>b.textContent==='Actual size').click())
  await new Promise(r=>setTimeout(r,30))
  assert.equal(await run(()=>document.querySelector('#image img').style.width),'1000px')
  await run(()=>document.querySelector('#image [aria-label="Zoom in"]').click())
  await new Promise(r=>setTimeout(r,30))
  assert.equal(await run(()=>document.querySelector('#image img').style.width),'1100px')
  await run(()=>[...document.querySelectorAll('#image button')].find(b=>b.textContent==='Fit').click())
  await new Promise(r=>setTimeout(r,30))
  assert.ok(await run(()=>parseFloat(document.querySelector('#image img').style.width)<500))
  await run(()=>document.querySelector('#csv [aria-label="Zoom in"]').click())
  await new Promise(r=>setTimeout(r,30))
  assert.equal(await run(()=>document.querySelector('#csv [role="grid"]').style.zoom),'1.1')
  await run(()=>{const c=document.querySelector('#csv .csv-scroll');c.scrollTop=15000;c.dispatchEvent(new Event('scroll',{bubbles:true}))})
  await new Promise(r=>setTimeout(r,30))
  assert.ok(await run(()=>document.querySelector('#csv [aria-rowindex="488"]') !== null))
  await run(()=>document.querySelector('#csv [role="gridcell"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true})))
  await new Promise(r=>setTimeout(r,30))
  assert.ok(await run(()=>document.querySelector('#csv [role="gridcell"] input') !== null))
  const beforeWidth=await run(()=>parseFloat(document.querySelector('#csv [role="gridcell"]').style.width))
  await run(()=>{
    document.querySelector('#csv .csv-resize').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:200}))
    window.dispatchEvent(new PointerEvent('pointermove',{clientX:222}))
    window.dispatchEvent(new PointerEvent('pointerup'))
  })
  await new Promise(r=>setTimeout(r,30))
  assert.equal(await run(()=>parseFloat(document.querySelector('#csv [role="gridcell"]').style.width)),beforeWidth+20)
  console.log('PASS: paged overflow edges, toolbar and cursor anchoring; CSV zoom, virtual scrolling and editing; normal scroll, Cmd/Ctrl wheel, pane isolation, two-axis anchor, zoom limit, image actual size and zoom')
  app.exit(0)
 }catch(error){console.error(error);app.exit(1)}
})`
  )
  const code = await new Promise((done, reject) => {
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    const child = spawn(
      electron,
      [join(directory, 'main.cjs'), '--user-data-dir=' + join(directory, 'profile')],
      { stdio: 'inherit', env }
    )
    const timer = setTimeout(() => child.kill(), 30000)
    child.on('error', reject)
    child.on('exit', (code, signal) => {
      clearTimeout(timer)
      if (signal) console.error('Electron terminated:', signal)
      done(code)
    })
  })
  if (code !== 0) process.exitCode = 1
} finally {
  await rm(directory, { recursive: true, force: true })
}
