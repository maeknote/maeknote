import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import electron from 'electron'

const repo = resolve(import.meta.dirname, '../..')

/**
 * Starts the build in out/ with its own workspace and profile, runs `main` inside its main
 * process, and exits this process with the result. `main` is sent over as source text, so it can
 * use only its argument:
 *
 *   electron            the electron module, for replacing dialogs and the like
 *   page(code)          evaluates code in the app window
 *   until(code, label)  waits until code is truthy there, and returns the value
 *   ...data             the values passed as `data`
 */
export async function runBuiltApp(name, { prepare, tabs = [], data = {}, main }) {
  const base = await realpath(await mkdtemp(join(tmpdir(), `maek-${name}-`)))
  const workspace = join(base, 'workspace')
  const profile = join(base, 'profile')
  await mkdir(join(workspace, '.maek'), { recursive: true })
  await mkdir(profile)
  await prepare?.(workspace)
  await writeFile(
    join(workspace, '.maek/tabs.json'),
    JSON.stringify({
      version: 5,
      activeTabId: tabs.length ? join(workspace, tabs[0].name) : null,
      tabs: tabs.map((tab) => ({
        id: join(workspace, tab.name),
        parentName: 'workspace',
        isEphemeral: false,
        viewKind: 'editor',
        ...tab
      }))
    })
  )
  await writeFile(
    join(profile, 'maeknote-app-config.json'),
    JSON.stringify({
      hasCompletedInitialWorkspaceSetup: true,
      hasSeenOnboarding: true,
      lastWorkspacePath: workspace,
      maekWorkspaces: [{ path: workspace, name: 'workspace' }]
    })
  )
  const out = process.env.MAEK_TEST_BUILD ?? join(repo, 'out')
  await writeFile(
    join(base, 'main.cjs'),
    `const electron = require('electron')
const { app, BrowserWindow } = electron
const fail = (error) => { console.error(error); app.exit(1) }
process.on('uncaughtException', fail)
setTimeout(() => fail('Timed out'), 60000)
app.setPath('userData', ${JSON.stringify(profile)})
BrowserWindow.prototype.show = function () {}
require(${JSON.stringify(join(out, 'main/index.js'))})
async function until(code, label = code) {
  for (const end = Date.now() + 20000; Date.now() < end; ) {
    const value = await page(code)
    if (value) return value
    await new Promise((done) => setTimeout(done, 40))
  }
  throw new Error('Still waiting: ' + label)
}
function page(code) {
  const window = BrowserWindow.getAllWindows()
    .find((each) => each.webContents.getURL().startsWith('maek-app:'))
  return window?.webContents.executeJavaScript(code)
}
app.whenReady().then(async () => {
  app.dock?.hide()
  await (${main.toString().replace(/^async main\(/, 'async function main(')})({ electron, page, until, ...${JSON.stringify(data)} })
  app.exit(0)
}).catch(fail)
`
  )
  const child = spawn(electron, [join(base, 'main.cjs')], {
    cwd: repo,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined },
    stdio: 'inherit'
  })
  const code = await new Promise((done) => child.on('exit', done))
  await rm(base, { recursive: true, force: true })
  process.exit(code ?? 1)
}
