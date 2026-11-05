// Runs a browser bundle in a hidden Electron window and prints what it puts in
// window.__result as JSON between markers. Used by tests that need a real DOM
// (Tiptap). Usage: electron scripts/lib/runInWindow.cjs <bundle.js>
const { app, BrowserWindow } = require('electron')
const { readFileSync } = require('fs')

const timer = setTimeout(() => {
  console.log('@@RESULT@@' + JSON.stringify({ error: 'timeout' }))
  app.exit(1)
}, 60000)

app.whenReady().then(async () => {
  let result
  try {
    const window = new BrowserWindow({ show: false, width: 1200, height: 800 })
    await window.loadURL('data:text/html,<!doctype html><html><body></body></html>')
    await window.webContents.executeJavaScript(`${readFileSync(process.argv[2], 'utf8')};0`)
    result = await window.webContents.executeJavaScript('window.__result')
  } catch (error) {
    result = { error: String(error && error.stack ? error.stack : error) }
  }
  clearTimeout(timer)
  console.log('@@RESULT@@' + JSON.stringify(result))
  app.exit(0)
})
