import { build } from 'esbuild'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import electron from 'electron'

const directory = await mkdtemp(join(tmpdir(), 'maek-view-tabs-'))
try {
  await writeFile(
    join(directory, 'components.ts'),
    `export { FileNameLabel } from '${resolve('src/renderer/shared/components/FileNameLabel')}'\nexport const useToast = () => ({ showToast: () => {} })`
  )
  await build({
    stdin: {
      contents: `
import React from 'react'
import {createRoot} from 'react-dom/client'
import {Tab} from './src/renderer/features/editor/components/Tab'
import {useTabStore} from './src/renderer/features/editor/stores/tabStore'
import {splitFrontmatter} from './src/renderer/features/editor/utils/frontmatter'
window.api = {}
function open(id) { const parsed=splitFrontmatter('hello'); useTabStore.getState().openTab(id,id,'',{...parsed,viewKind:'editor',previewFormat:null,diskFileContent:'hello',diskBaseline:null},false) }
open('Brief.md'); useTabStore.getState().setSplitLayout('columns-2')
const first=useTabStore.getState().activeViewGroupId
open('Research.pdf'); const single=useTabStore.getState().activeViewGroupId
useTabStore.getState().activateViewGroup(first); useTabStore.getState().openInPane(useTabStore.getState().splitPanes[1].id,'Research.pdf')
useTabStore.getState().setActivePane(useTabStore.getState().splitPanes[0].id)
useTabStore.getState().createSplitView('columns-3'); const third=useTabStore.getState().activeViewGroupId
window.fixture={first,single,third,store:useTabStore}
function App(){ const state=useTabStore(); return <div role="tablist" style={{height:40,display:'flex'}}>{state.viewGroups.map(view=>{const tab=view.panes.flatMap(p=>state.tabs.filter(t=>t.id===p.activeTabId))[0];return <Tab key={view.id} tab={{...tab,id:view.id}} isActive={state.activeViewGroupId===view.id} showParentName={false} onDragStart={()=>{}} onDragEnd={()=>{}}/>})}</div> }
createRoot(document.getElementById('root')).render(<App/>);
`,
      loader: 'jsx',
      resolveDir: process.cwd()
    },
    bundle: true,
    outfile: join(directory, 'renderer.js'),
    jsx: 'automatic',
    alias: {
      '@renderer/shared/components': join(directory, 'components.ts'),
      '@renderer/features/spreadsheet': resolve(
        'scripts/fixtures/save-pipeline/spreadsheetStub.ts'
      ),
      '@renderer': resolve('src/renderer'),
      '@shared': resolve('src/shared')
    },
    define: { 'process.env.NODE_ENV': '"production"' }
  })
  await writeFile(
    join(directory, 'index.html'),
    '<div id="root"></div><script src="renderer.js"></script>'
  )
  await writeFile(
    join(directory, 'main.cjs'),
    `
const {app,BrowserWindow}=require('electron');const assert=require('node:assert/strict');
app.setPath('userData', ${JSON.stringify(join(directory, 'profile'))});
app.whenReady().then(async()=>{const win=new BrowserWindow({show:false,width:1000,height:600});try{
await win.loadFile(${JSON.stringify(join(directory, 'index.html'))});
const run=fn=>win.webContents.executeJavaScript('('+fn.toString()+')()');
for(let i=0;i<100;i++){if(await run(()=>document.querySelectorAll('[role=tab]').length===3))break;await new Promise(r=>setTimeout(r,20))}
assert.equal(await run(()=>document.querySelectorAll('[role=tab]').length),3);
assert.equal(await run(()=>document.querySelector('[data-tab-id="'+window.fixture.single+'"] svg:not(button svg)')!==null),false);
assert.equal(await run(()=>document.querySelector('[data-tab-id="'+window.fixture.first+'"] .lucide-columns-2')!==null),true);
await run(()=>document.querySelector('[data-tab-id="'+window.fixture.first+'"]').click());await new Promise(r=>setTimeout(r,30));
assert.equal(await run(()=>window.fixture.store.getState().splitLayout),'columns-2');
assert.deepEqual(await run(()=>window.fixture.store.getState().splitPanes.map(p=>p.activeTabId)),['Brief.md','Research.pdf']);
await run(()=>document.querySelector('[data-tab-id="'+window.fixture.single+'"]').click());await new Promise(r=>setTimeout(r,30));
assert.equal(await run(()=>window.fixture.store.getState().splitLayout),'single');
console.log('PASS: real React tabs select whole views and show icons only on split tabs');app.exit(0)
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
