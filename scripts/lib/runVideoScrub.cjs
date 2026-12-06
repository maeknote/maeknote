// Drags across the timeline of a video's native controls with real mouse input
// and reports what the page saw. The bundle defines window.__scrub with
// `cases`, `prepare(name)` -> { x0, x1, y } in window coordinates, and
// `finish(name)` -> a JSON-safe result.
// Videos are served from scripts/fixtures/media as test-media://fixture/<name>.
// Usage: electron scripts/lib/runVideoScrub.cjs <bundle.js>
const { app, BrowserWindow, protocol } = require('electron')
const { readFileSync } = require('fs')
const { basename, join } = require('path')

protocol.registerSchemesAsPrivileged([
  { scheme: 'test-media', privileges: { standard: true, secure: true, stream: true } }
])

function serveFixture(request) {
  const bytes = readFileSync(
    join(__dirname, '..', 'fixtures', 'media', basename(new URL(request.url).pathname))
  )
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') || '')
  const start = range ? Number(range[1]) : 0
  const end = range && range[2] ? Math.min(Number(range[2]), bytes.length - 1) : bytes.length - 1
  const headers = { 'content-type': 'video/mp4', 'accept-ranges': 'bytes' }
  if (range) headers['content-range'] = `bytes ${start}-${end}/${bytes.length}`
  return new Response(bytes.subarray(start, end + 1), { status: range ? 206 : 200, headers })
}

const timer = setTimeout(() => {
  console.log('@@RESULT@@' + JSON.stringify({ error: 'timeout' }))
  app.exit(1)
}, 60000)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

app.whenReady().then(async () => {
  protocol.handle('test-media', serveFixture)
  let result = {}
  try {
    const window = new BrowserWindow({
      show: false,
      width: 1600,
      height: 900,
      webPreferences: { backgroundThrottling: false }
    })
    const run = (code) => window.webContents.executeJavaScript(code)
    await window.loadURL(
      'data:text/html,<!doctype html><html><body style="margin:0"></body></html>'
    )
    await run(`${readFileSync(process.argv[2], 'utf8')};0`)
    for (const name of await run('window.__scrub.cases')) {
      const { x0, x1, y } = await run(`window.__scrub.prepare(${JSON.stringify(name)})`)
      const send = (type, x, modifiers = []) =>
        window.webContents.sendInputEvent({
          type,
          x: Math.round(x),
          y: Math.round(y),
          button: 'left',
          clickCount: 1,
          modifiers
        })
      send('mouseMove', (x0 + x1) / 2)
      await wait(400)
      send('mouseDown', x0)
      await wait(60)
      for (let step = 1; step <= 40; step += 1) {
        send('mouseMove', x0 + ((x1 - x0) * step) / 40, ['leftButtonDown'])
        await wait(16)
      }
      send('mouseUp', x1)
      await wait(400)
      result[name] = await run(`window.__scrub.finish(${JSON.stringify(name)})`)
    }
  } catch (error) {
    result = { error: String(error && error.stack ? error.stack : error) }
  }
  clearTimeout(timer)
  console.log('@@RESULT@@' + JSON.stringify(result))
  app.exit(0)
})
