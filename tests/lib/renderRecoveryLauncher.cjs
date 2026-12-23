const { app, BrowserWindow, ipcMain, dialog } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const config = JSON.parse(fs.readFileSync(process.env.MAEK_RENDER_RECOVERY_CONFIG, 'utf8'))
app.setPath('userData', config.profile)
app.setPath('crashDumps', config.profile)
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
app.commandLine.appendSwitch('disable-renderer-backgrounding')
const result = {
  scenario: config.scenario,
  fixture: config.fixtureInfo,
  progress: [],
  processEvents: [],
  errors: [],
  peakRendererWorkingSetKiB: 0
}
if (config.scenario === 'app-crash') {
  dialog.showMessageBox = async (_window, options) => {
    result.recoveryPrompts = (result.recoveryPrompts ?? 0) + 1
    result.recoveryButtons = options.buttons
    return { response: 0, checkboxChecked: false }
  }
}
let finished = false
let xlsxSupervisor
function progress(value) {
  result.progress.push(value)
  fs.appendFileSync(config.result + '.jsonl', JSON.stringify(value) + '\n')
}
function finish(extra = {}) {
  if (finished) return
  finished = true
  xlsxSupervisor?.shutdown()
  fs.writeFileSync(config.result, JSON.stringify({ ...result, ...extra }, null, 2))
  app.exit(0)
}
setTimeout(() => finish({ outcome: 'watchdog-timeout' }), config.timeoutMs)
setInterval(() => {
  const renderer = app.getAppMetrics().find((entry) => entry.type === 'Tab')
  if (!renderer) return
  result.peakRendererWorkingSetKiB = Math.max(
    result.peakRendererWorkingSetKiB,
    renderer.memory.workingSetSize
  )
  if (renderer.memory.workingSetSize > 1024 * 1024) finish({ outcome: 'memory-guard-stop' })
}, 200)
app.on('child-process-gone', (_event, details) => result.processEvents.push(details))

async function run(win) {
  const wc = win.webContents
  wc.setBackgroundThrottling(false)
  wc.on('render-process-gone', (_event, details) => {
    result.processEvents.push(details)
    progress({ stage: 'renderer gone', ...details })
  })
  wc.on('console-message', (event) => {
    if (event.level === 'error') result.errors.push(event.message.slice(0, 2000))
  })
  await new Promise((resolve) => wc.once('did-finish-load', resolve))
  wc.on('did-finish-load', () => progress({ stage: 'loaded-again' }))
  result.environment = { electron: process.versions.electron, chrome: process.versions.chrome }
  if (config.scenario.startsWith('app-')) {
    const deadline = Date.now() + 15000
    const selector = config.fixtureInfo.workbook ? '[role="gridcell"]' : '.ProseMirror'
    let ready = false
    while (Date.now() < deadline) {
      if (
        await wc.executeJavaScript(`Boolean(document.querySelector(${JSON.stringify(selector)}))`)
      ) {
        ready = true
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    result.before = await wc.executeJavaScript(
      '({root:document.getElementById("root").childElementCount, editor:!!document.querySelector(".ProseMirror"), blocks:document.querySelector(".ProseMirror")?.children.length ?? 0, cells:document.querySelectorAll("[role=gridcell]").length})'
    )
    if (!ready) return finish({ outcome: 'app-document-not-ready' })
    if (config.scenario !== 'app-crash') return finish({ outcome: 'app-document-ready' })
    wc.forcefullyCrashRenderer()
    await new Promise((resolve) => setTimeout(resolve, 1500))
    return finish({
      outcome: 'forced-crash-observed',
      windowAlive: !win.isDestroyed(),
      rendererCrashed: wc.isCrashed(),
      recoveredAfterExplicitReload:
        !wc.isCrashed() &&
        (await wc
          .executeJavaScript('Boolean(document.querySelector(".ProseMirror"))')
          .catch(() => false)),
      reloads: result.progress.filter((p) => p.stage === 'loaded-again').length
    })
  }
  const dbg = wc.debugger
  dbg.attach('1.3')
  if (config.profileCpu) {
    await dbg.sendCommand('Profiler.enable')
    await dbg.sendCommand('Profiler.start')
  }
  progress({ stage: 'starting probe' })
  try {
    result.observation = await wc.executeJavaScript(
      `window.runProbe(${JSON.stringify({ scenario: config.scenario })})`
    )
    if (config.profileCpu) {
      const { profile } = await dbg.sendCommand('Profiler.stop')
      fs.writeFileSync(config.result + '.cpuprofile', JSON.stringify(profile))
    }
    const unexpected = result.observation.errors.length > 0 && !config.scenario.startsWith('fault-')
    finish({ outcome: unexpected ? 'unexpected-component-error' : 'completed' })
  } catch (error) {
    finish({ outcome: 'probe-rejected', error: String(error.stack ?? error) })
  }
}

ipcMain.handle('probe:fixture', () => {
  const bytes = fs.readFileSync(config.fixture)
  return Uint8Array.from(bytes).buffer
})
ipcMain.handle('probe:progress', (_event, value) => progress(value))
ipcMain.handle('probe:xlsx', (event, request) => {
  xlsxSupervisor ??= require(path.join(config.bundle, 'xlsxSupervisor.js')).xlsxPreviewSupervisor
  return xlsxSupervisor.read(event.sender.id, { ...request, filePath: config.fixture })
})
ipcMain.handle('probe:xlsx-cancel', (event, id) => xlsxSupervisor?.cancel(event.sender.id, id))
if (config.scenario.startsWith('app-')) {
  let started = false
  app.on('browser-window-created', (_event, win) => {
    win.on('show', () => win.hide())
    // A first start also opens a short-lived hidden window that reads old CSV view settings.
    win.webContents.once('did-start-navigation', ({ url }) => {
      if (started || !url.startsWith('maek-app:')) return
      started = true
      run(win).catch((error) =>
        finish({ outcome: 'launcher-error', error: String(error.stack ?? error) })
      )
    })
  })
  try {
    require(config.mainEntry)
  } catch (error) {
    finish({ outcome: 'launcher-error', error: String(error.stack ?? error) })
  }
} else {
  app.whenReady().then(() => {
    const win = new BrowserWindow({
      show: false,
      width: 1100,
      height: 740,
      webPreferences: { preload: path.join(config.bundle, 'preload.cjs'), sandbox: true }
    })
    run(win).catch((error) =>
      finish({ outcome: 'launcher-error', error: String(error.stack ?? error) })
    )
    win.loadFile(path.join(config.bundle, 'index.html'))
  })
}
