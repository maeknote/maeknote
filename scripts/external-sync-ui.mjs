// Exercise focus recovery, the reload command, and PDF-style page restoration
// with the real React hooks and components in an isolated Electron window.
import { build } from 'esbuild'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import electron from 'electron'

const directory = await mkdtemp(join(tmpdir(), 'maek-external-sync-ui-'))
try {
  await build({
    stdin: {
      contents: `
import React, {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {LayoutProvider} from './src/renderer/context'
import {ToastProvider} from './src/renderer/shared/components'
import {useTabStore} from './src/renderer/features/editor/stores/tabStore'
import {splitFrontmatter,createEmptyFrontmatterState} from './src/renderer/features/editor/utils/frontmatter'
import {useOpenTabDiskCheck} from './src/renderer/features/editor/hooks/useOpenTabDiskCheck'
import {useGlobalShortcuts} from './src/renderer/features/editor/hooks/useGlobalShortcuts'
import {FilePicker} from './src/renderer/features/editor/components/FilePicker'
import {DocumentViewer} from './src/renderer/features/editor/components/preview/DocumentViewer'
import {useTabPreviewScale} from './src/renderer/features/editor/hooks/useTabPreviewScale'
import {PaneViewContext} from './src/renderer/features/editor/context/PaneViewContext'
let content='old',mtime=1,reads=0,confirmed=0,allowDiscard=false
const baseline=()=>({hash:content,mtimeMs:mtime,size:content.length})
window.confirm=()=>{confirmed++;return allowDiscard}
window.api={
 getAppSettings:async()=>({success:false}),setAppSettings:async()=>{},recordDiagnostic:()=>{},
 statBatch:async paths=>paths.map(()=>baseline()),
 readFile:async path=>{reads++;return {success:true,kind:'markdown',content,filePath:path,baseline:baseline()}}
}
useTabStore.getState().openTab('/w/note.md','note.md','',splitFrontmatter(content,baseline()),false)
useTabStore.getState().openTab('/w/test.pdf','test.pdf','',{viewKind:'preview',previewFormat:'pdf',bodyContent:'',frontmatter:createEmptyFrontmatterState(),diskFileContent:'',diskBaseline:null},false)
useTabStore.getState().setActiveTab('/w/note.md')
// The editor keys scroll and zoom by document session and pane.
const {tabs,viewGroups}=useTabStore.getState()
const pdfKey=tabs.find(tab=>tab.id==='/w/test.pdf').sessionId+':'+viewGroups.flatMap(view=>view.panes).find(pane=>pane.activeTabId==='/w/test.pdf').id
function Pages({height}) {
 const [scale]=useTabPreviewScale('/w/test.pdf')
 return <div id="pages" style={{height:250,width:300}}><DocumentViewer tabId="/w/test.pdf"><div data-pdf-page="1" style={{height:height*scale,width:200}}/><div data-pdf-page="2" style={{height:height*scale,width:200}}/><div data-pdf-page="3" style={{height:height*scale,width:200}}/></DocumentViewer></div>
}
function Harness(){
 useOpenTabDiskCheck()
 const [picker,setPicker]=useState(null)
 const [pages,setPages]=useState({mounted:true,height:400})
 useGlobalShortcuts({onOpenFilePicker:commands=>setPicker(commands?'>':'')})
 const body=useTabStore(state=>state.tabs.find(tab=>tab.id==='/w/note.md')?.bodyContent)
 window.testApi={
  editDisk:value=>{content=value;mtime++}, dirty:()=>useTabStore.getState().updateBodyContent('/w/note.md','draft'),
  current:()=>useTabStore.getState().tabs.find(tab=>tab.id==='/w/note.md'),reads:()=>reads,confirmed:()=>confirmed,
  allowDiscard:()=>allowDiscard=true, pages:(mounted,height=400)=>setPages({mounted,height}),
  scale:()=>useTabStore.getState().updatePreviewScale(pdfKey,1.5),
  pageScale:()=>useTabStore.getState().previewScalesByTabId[pdfKey]
 }
 return <><div id="body">{body}</div>{picker!==null&&<FilePicker initialQuery={picker} onClose={()=>setPicker(null)}/>}{pages.mounted&&<PaneViewContext.Provider value={pdfKey}><Pages height={pages.height}/></PaneViewContext.Provider>}</>
}
createRoot(document.getElementById('root')).render(<LayoutProvider><ToastProvider><Harness/></ToastProvider></LayoutProvider>)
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
  await writeFile(
    join(directory, 'index.html'),
    `<!doctype html><style>
#pages>div{height:100%;display:flex;flex-direction:column}
#pages>div>div:last-child{flex:1;min-height:0;overflow:auto;padding:20px;box-sizing:border-box}
#pages>div>div:last-child>div.flex{display:flex;flex-direction:column;align-items:center;gap:20px;width:max-content;min-width:100%}
</style><div id="root"></div><script src="renderer.js"></script>`
  )
  await writeFile(
    join(directory, 'main.cjs'),
    `
const {app,BrowserWindow}=require('electron')
const assert=require('node:assert/strict')
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:1000,height:900})
 win.webContents.on('console-message',event=>{if(event.level==='error')console.error(event.message)})
 const run=fn=>win.webContents.executeJavaScript('('+fn.toString()+')()')
 const sleep=ms=>new Promise(done=>setTimeout(done,ms))
 const wait=async fn=>{for(let i=0;i<150;i++){if(await run(fn))return;await sleep(20)}throw Error('UI timeout: '+fn.toString())}
 const command=async()=>{await run(()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'P',metaKey:true,shiftKey:true,bubbles:true})));await wait(()=>!!document.querySelector('[aria-label="Search commands"]'))}
 try{
  await win.loadFile(${JSON.stringify(join(directory, 'index.html'))})
  await wait(()=>!!window.testApi)
  await sleep(250)
  assert.equal(await run(()=>window.testApi.reads()),0)
  await run(()=>{window.testApi.editDisk('external focus');window.dispatchEvent(new Event('focus'))})
  await wait(()=>document.querySelector('#body').textContent==='external focus')
  await run(()=>{window.testApi.dirty();window.testApi.editDisk('external conflict');document.dispatchEvent(new Event('visibilitychange'))})
  await wait(()=>window.testApi.current().saveState?.status==='conflict')
  assert.equal(await run(()=>document.querySelector('#body').textContent),'draft')
  await command()
  assert.equal(await run(()=>document.querySelector('[role="option"]').textContent),'Reload from Disk')
  await run(()=>document.querySelector('[aria-label="Search commands"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})))
  await wait(()=>!document.querySelector('[aria-label="Search commands"]'))
  assert.equal(await run(()=>window.testApi.confirmed()),1)
  assert.equal(await run(()=>document.querySelector('#body').textContent),'draft')
  await run(()=>window.testApi.allowDiscard())
  await command()
  await run(()=>document.querySelector('[role="option"]').click())
  await wait(()=>document.querySelector('#body').textContent==='external conflict')
  // Save page 2 at 25% of its height, then reload with a different page size.
  await run(()=>window.testApi.scale())
  await sleep(50)
  await run(()=>{const c=document.querySelector('#pages>div>div:last-child');const p=c.querySelector('[data-pdf-page="2"]');c.scrollTop+=p.getBoundingClientRect().top-c.getBoundingClientRect().top+p.getBoundingClientRect().height*.25-20;c.dispatchEvent(new Event('scroll'))})
  await sleep(180)
  await run(()=>window.testApi.pages(false))
  await wait(()=>!document.querySelector('#pages'))
  await run(()=>window.testApi.pages(true,600))
  await wait(()=>{const c=document.querySelector('#pages>div>div:last-child');const p=c?.querySelector('[data-pdf-page="2"]');return !!p&&Math.abs((c.getBoundingClientRect().top+20-p.getBoundingClientRect().top)/p.getBoundingClientRect().height-.25)<.01})
  assert.equal(await run(()=>window.testApi.pageScale()),1.5)
  console.log('PASS: focus and visibility recovery, dirty conflict, Cmd+Shift+P reload command, discard confirmation, PDF page fraction and zoom across reload')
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
