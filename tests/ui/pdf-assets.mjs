// PDFs that need a file from pdfjs-dist while they are drawn: Korean text without an embedded font
// (character maps) and a JPEG 2000 image (decoder). Without those files both pages stay white.
// Requires a build in out/; all data lives in a temporary folder.
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import electron from 'electron'

const repo = resolve(import.meta.dirname, '../..')
const base = await realpath(await mkdtemp(join(tmpdir(), 'maek-pdf-assets-')))
const workspace = join(base, 'workspace')
const files = ['korean-text.pdf', 'jpeg2000-image.pdf']
await cp(join(repo, 'tests/fixtures/pdf'), workspace, { recursive: true })
await mkdir(join(workspace, '.maek'))
await writeFile(
  join(workspace, '.maek/tabs.json'),
  JSON.stringify({
    version: 5,
    activeTabId: join(workspace, files[0]),
    tabs: files.map((name) => ({
      id: join(workspace, name),
      name,
      parentName: 'workspace',
      isEphemeral: false,
      viewKind: 'preview'
    }))
  })
)
await mkdir(join(base, 'profile'))
await writeFile(
  join(base, 'profile/maeknote-app-config.json'),
  JSON.stringify({
    hasCompletedInitialWorkspaceSetup: true,
    hasSeenOnboarding: true,
    lastWorkspacePath: workspace,
    maekWorkspaces: [{ path: workspace, name: 'workspace' }]
  })
)

/** Runs in the page: how many pixels of the largest canvas are not white. */
const inkPixels = `(() => {
  const canvas = [...document.querySelectorAll('canvas')]
    .sort((a, b) => b.width * b.height - a.width * a.height)[0]
  if (!canvas?.width) return 0
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
  let ink = 0
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] && data[i + 1] < 128) ink++
  return ink
})()`

await writeFile(
  join(base, 'main.cjs'),
  `const { app, BrowserWindow } = require('electron')
app.setPath('userData', ${JSON.stringify(join(base, 'profile'))})
BrowserWindow.prototype.show = function () {}
process.on('uncaughtException', (error) => { console.error(error); app.exit(1) })
setTimeout(() => { console.error('Timed out'); app.exit(124) }, 60000)
require(process.env.MAEK_TEST_MAIN)
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
app.whenReady().then(async () => {
  app.dock?.hide()
  const page = () => BrowserWindow.getAllWindows()
    .find((window) => window.webContents.getURL().startsWith('maek-app:'))?.webContents
  while (!page()) await sleep(25)
  for (const name of ${JSON.stringify(files)}) {
    const tab = \`document.querySelector('[role="tab"][aria-label="\${name}"]')\`
    while (!(await page().executeJavaScript('!!' + tab))) await sleep(25)
    await page().executeJavaScript(tab + '.click()')
    let ink = 0
    for (let tries = 0; ink < 1000 && tries < 200; tries++) {
      await sleep(50)
      ink = await page().executeJavaScript(${JSON.stringify(inkPixels)})
    }
    if (ink < 1000) { console.error(name + ' stayed white'); return app.exit(1) }
    console.log('PASS: ' + name + ' is drawn')
  }
  app.exit(0)
}).catch((error) => { console.error(error); app.exit(1) })
`
)

const child = spawn(electron, [join(base, 'main.cjs')], {
  cwd: repo,
  env: {
    ...process.env,
    ELECTRON_RUN_AS_NODE: undefined,
    MAEK_TEST_MAIN: join(process.env.MAEK_TEST_BUILD ?? join(repo, 'out'), 'main/index.js')
  },
  stdio: 'inherit'
})
const code = await new Promise((done) => child.on('exit', done))
await rm(base, { recursive: true, force: true })
process.exit(code ?? 1)
