// Run the reduced-mode multi-window and PDF reload matrix against a production build.
// Requires `npm run build`; all data lives in an isolated temporary profile.
import { mkdtemp, mkdir, writeFile, realpath, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import electron from 'electron'
const base = await realpath(await mkdtemp(join(tmpdir(), 'maek-external-app-')))
const root = join(base, 'workspace'),
  note = join(root, 'a/b/c/note.md'),
  pdf = join(root, 'a/b/c/sample.pdf')
await mkdir(join(root, 'a/b/c'), { recursive: true })
await mkdir(join(root, '.maek'))
await mkdir(join(base, 'profile'))
await Promise.all(Array.from({ length: 510 }, (_, i) => mkdir(join(root, `folder-${i}`))))
await writeFile(note, '# Original\n\nInitial body.\n')
function makePdf(count, height = 500) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${Array.from({ length: count }, (_, i) => `${i + 3} 0 R`).join(' ')}] /Count ${count} >>`,
    ...Array.from(
      { length: count },
      () => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 ${height}] /Resources << >> >>`
    )
  ]
  let text = '%PDF-1.4\n'
  const offsets = [0]
  for (const [i, obj] of objects.entries()) {
    offsets.push(Buffer.byteLength(text))
    text += `${i + 1} 0 obj\n${obj}\nendobj\n`
  }
  const start = Buffer.byteLength(text)
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((n) => String(n).padStart(10, '0') + ' 00000 n \n')
    .join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
  return text
}
await writeFile(pdf, makePdf(3))
await writeFile(
  join(root, '.maek/tabs.json'),
  JSON.stringify({
    version: 5,
    activeTabId: note,
    tabs: [
      { id: note, name: 'note.md', parentName: 'c', isEphemeral: false, viewKind: 'editor' },
      { id: pdf, name: 'sample.pdf', parentName: 'c', isEphemeral: false, viewKind: 'preview' }
    ]
  })
)
await writeFile(
  join(base, 'profile/maeknote-app-config.json'),
  JSON.stringify({
    hasCompletedInitialWorkspaceSetup: true,
    hasSeenOnboarding: true,
    lastWorkspacePath: null,
    workspaceFolders: [],
    maekWorkspaces: []
  })
)
const harness = String.raw`
const {app,BrowserWindow,dialog}=require('electron');const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict')
const base=__dirname,root=path.join(base,'workspace'),note=path.join(root,'a/b/c/note.md'),pdf=path.join(root,'a/b/c/sample.pdf')
app.setPath('userData',path.join(base,'profile'));BrowserWindow.prototype.show=function(){};dialog.showOpenDialog=async()=>({canceled:false,filePaths:[root]})
setTimeout(()=>{console.error('TIMEOUT');app.exit(124)},60000)
require(process.env.MAEK_EXTERNAL_MAIN)
const sleep=ms=>new Promise(r=>setTimeout(r,ms));const run=(w,code)=>w.webContents.executeJavaScript(code)
async function until(fn,label){for(let i=0;i<250;i++){if(await fn())return;await sleep(25)}throw Error('Timeout '+label)}
app.whenReady().then(async()=>{try{
 app.dock?.hide()
 const windows=()=>BrowserWindow.getAllWindows().filter(w=>w.webContents.getURL().startsWith('maek-app:'))
 await until(()=>windows().length===1,'window');const first=windows()[0]
 await until(async()=>await run(first,'!!window.api && [...document.querySelectorAll("button")].some(b=>b.textContent.trim()==="Open Folder")'),'empty ui')
 await run(first,'[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Open Folder").click()')
 await until(async()=>await run(first,'document.querySelector(".tiptap")?.textContent.includes("Initial body")'),'restored note')
 // Sidebar visibility must not own watcher or stat availability.
 await run(first,'document.querySelector("[aria-label=\\"Close sidebar\\"]").click()')
 await until(async()=>await run(first,'!!document.querySelector("[aria-label=\\"Open left sidebar\\"]")'),'sidebar hidden')
 const hiddenStats=await run(first,'window.api.statBatch('+JSON.stringify([note,pdf])+')');assert.ok(hiddenStats.every(Boolean))
 fs.writeFileSync(note,'# Hidden sidebar\n\nExternal update while hidden\n')
 await until(async()=>await run(first,'document.querySelector(".tiptap")?.textContent.includes("External update while hidden")'),'hidden sidebar update')
 await run(first,'document.querySelector("[aria-label=\\"Open left sidebar\\"]").click()')
 await until(async()=>await run(first,'!!document.querySelector("[aria-label=\\"Close sidebar\\"]")'),'sidebar restored')
 // The fallback must work even with the watcher explicitly stopped.
 await run(first,'window.api.stopWatching({reason:"regression-fallback"})')
 fs.writeFileSync(note,'# Fallback\n\nPeriodic recovery\n')
 await until(async()=>await run(first,'document.querySelector(".tiptap")?.textContent.includes("Periodic recovery")'),'periodic fallback')
 await run(first,'window.api.startWatching('+JSON.stringify(root)+')')
 fs.writeFileSync(note,'# Original\n\nInitial body.\n')
 await until(async()=>await run(first,'document.querySelector(".tiptap")?.textContent.includes("Initial body")'),'reset after fallback')
 const batch=await run(first,'window.api.statBatch('+JSON.stringify([note,pdf])+')');assert.equal(batch.length,2);assert.ok(batch.every(Boolean))
 // Pin this real worker session to the exact reduced-mode roots from the bug.
 const scope={openFilePaths:[note,pdf],databaseFolderPaths:[],expandedFolderPaths:[]}
 await run(first,'window.api.updateWatchScope('+JSON.stringify(scope)+')')
 await run(first,'window.api.openWorkspaceInNewWindow({workspacePath:'+JSON.stringify(root)+'})')
 await until(()=>windows().length===2,'second window');const second=windows().find(w=>w!==first)
 await until(async()=>await run(second,'document.querySelector(".tiptap")?.textContent.includes("Initial body")'),'second restored note')
 await run(second,'window.api.updateWatchScope('+JSON.stringify(scope)+')')
 await sleep(500)
 await run(first,'(()=>{const e=document.querySelector(".tiptap");e.focus();const r=document.createRange();r.selectNodeContents(e);r.collapse(false);getSelection().removeAllRanges();getSelection().addRange(r)})()')
 first.webContents.insertText(' app autosave')
 await until(()=>fs.readFileSync(note,'utf8').includes('app autosave'),'autosave')
 await until(async()=>await run(second,'document.querySelector(".tiptap")?.textContent.includes("app autosave")'),'autosave fanout')
 for(let i=1;i<=3;i++){
  const content='# External '+i+'\n\nAgent edit '+i+'\n'
  if(i===2){fs.writeFileSync(note+'.maek-tmp',content);fs.renameSync(note+'.maek-tmp',note)}else fs.writeFileSync(note,content)
  await until(async()=>await run(first,'document.querySelector(".tiptap")?.textContent.includes("Agent edit '+i+'")')&&await run(second,'document.querySelector(".tiptap")?.textContent.includes("Agent edit '+i+'")'),'agent edit '+i)
 }
 second.destroy();await sleep(200)
 fs.writeFileSync(note,'# Surviving window\n\nAgent edit after close\n')
 await until(async()=>await run(first,'document.querySelector(".tiptap")?.textContent.includes("Agent edit after close")'),'after close')
 console.log('PASS: production app, reduced workspace, two windows, actual autosave, three external writes, close second window, external write still delivered')
 await run(first,'document.querySelector("[role=\\"tab\\"][aria-label=\\"sample.pdf\\"]").click()')
 await until(async()=>await run(first,'document.querySelectorAll("[data-pdf-page]").length===3'),'PDF loaded')
 await run(first,'document.querySelector("[aria-label=\\"Zoom in\\"]").click()')
 await sleep(100)
 const zoom=await run(first,'document.querySelector("[aria-label=\\"Zoom in\\"]").previousElementSibling.textContent')
 await run(first,'(()=>{const p=document.querySelector("[data-pdf-page=\\"2\\"]");let c=p.parentElement;while(c&&getComputedStyle(c).overflowY!=="auto")c=c.parentElement;window.__pdfScroll=c;c.scrollTop+=p.getBoundingClientRect().top-c.getBoundingClientRect().top+p.getBoundingClientRect().height*.2-20;c.dispatchEvent(new Event("scroll"))})()')
 await sleep(200)
 fs.writeFileSync(pdf,process.env.MAEK_EXTERNAL_PDF)
 await until(async()=>await run(first,'document.querySelectorAll("[data-pdf-page]").length===4'),'PDF external reload')
 await sleep(300)
 assert.equal(await run(first,'document.querySelector("[aria-label=\\"Zoom in\\"]").previousElementSibling.textContent'),zoom)
 const fraction=await run(first,'(()=>{const p=document.querySelector("[data-pdf-page=\\"2\\"]");let c=p.parentElement;while(c&&getComputedStyle(c).overflowY!=="auto")c=c.parentElement;return(c.getBoundingClientRect().top+20-p.getBoundingClientRect().top)/p.getBoundingClientRect().height})()')
 assert.ok(Math.abs(fraction-.2)<.02,'PDF page fraction '+fraction)
 console.log('PASS: production PDF source reload changes page count, preserves zoom and page fraction with changed dimensions')
 app.exit(0)
}catch(error){console.error(error);app.exit(1)}})
`
await writeFile(join(base, 'main.cjs'), harness)
const env = {
  ...process.env,
  MAEK_EXTERNAL_MAIN: resolve(process.env.MAEK_EXTERNAL_MAIN ?? 'out/main/index.js'),
  MAEK_EXTERNAL_PDF: makePdf(4, 700)
}
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(electron, [join(base, 'main.cjs')], { env, stdio: 'inherit' })
const timer = setTimeout(() => child.kill('SIGKILL'), 65000)
const code = await new Promise((done, reject) => {
  child.on('exit', done)
  child.on('error', reject)
})
clearTimeout(timer)
console.log('fixture', base, 'exit', code)
if (code === 0) await rm(base, { recursive: true, force: true })
else process.exitCode = 1
