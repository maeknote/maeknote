// H03: inactive embedded HTML pages skip recurring function intervals only.
import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { loadTs } from '../lib/loadTs.mjs'

const { withPreviewActivity } = await loadTs('src/main/preview/customPages/activity.ts')

function scriptOf(html) {
  return /<script data-maek-preview-runtime>([\s\S]*?)<\/script>/.exec(html)[1]
}

/** Minimal window with manual timers so the test controls time. */
function createWindow({ embedded = true } = {}) {
  const timers = []
  const listeners = {}
  const posted = []
  const parent = { postMessage: (message) => posted.push(message) }
  const win = {
    setInterval: (fn, delay, ...args) => {
      timers.push({ fn, args, kind: 'interval' })
      return timers.length
    },
    setTimeout: (fn) => {
      timers.push({ fn, args: [], kind: 'timeout' })
      return timers.length
    },
    addEventListener: (type, fn) => (listeners[type] ??= []).push(fn),
    dispatchEvent: (event) => (listeners[event.type] ?? []).forEach((fn) => fn(event))
  }
  win.window = win
  win.parent = embedded ? parent : win
  const document = { hidden: false }
  const context = vm.createContext({
    window: win,
    document,
    CustomEvent: class {
      constructor(type, init) {
        this.type = type
        this.detail = init?.detail
      }
    }
  })
  const tick = () => timers.forEach((t) => (typeof t.fn === 'function' ? t.fn(...t.args) : null))
  const send = (data, source = parent) =>
    (listeners.message ?? []).forEach((fn) => fn({ source, data }))
  return { win, document, context, tick, send, posted, listeners }
}

test('prelude goes right after <head> so it runs before page scripts', () => {
  const html = withPreviewActivity('<!doctype html><html><head><script>x()</script></head></html>')
  assert.ok(html.indexOf('data-maek-preview-runtime') < html.indexOf('x()'))
  assert.match(withPreviewActivity('<p>no head</p>'), /^<script data-maek-preview-runtime>/)
})

test('inactive pauses function intervals; timeouts, string intervals and resume work', () => {
  const env = createWindow()
  vm.runInContext(scriptOf(withPreviewActivity('<head>')), env.context)
  assert.equal(JSON.stringify(env.posted), JSON.stringify([{ type: 'maek:preview-ready' }]))

  let intervalRuns = 0
  let timeoutRuns = 0
  const events = []
  env.win.addEventListener('maek:preview-activity', (event) => events.push(event.detail.active))
  env.win.setInterval((n) => (intervalRuns += n), 100, 1)
  env.win.setInterval('noop()', 100)
  env.win.setTimeout(() => (timeoutRuns += 1), 100)

  env.tick()
  assert.equal(intervalRuns, 1, 'active by default')

  env.send({ type: 'maek:preview-activity', active: false })
  env.tick()
  assert.equal(intervalRuns, 1, 'paused while inactive')
  assert.equal(timeoutRuns, 2, 'timeouts still run')

  env.send({ type: 'maek:preview-activity', active: false }, { other: true })
  env.send({ type: 'maek:preview-activity', active: 'yes' })
  env.send({ type: 'maek:preview-activity', active: true })
  env.tick()
  assert.equal(intervalRuns, 2, 'resumes when active again')
  assert.deepEqual(events, [false, true])

  env.document.hidden = true
  env.tick()
  assert.equal(intervalRuns, 2, 'paused while the window is hidden')
})

test('messages from other sources are ignored', () => {
  const env = createWindow()
  vm.runInContext(scriptOf(withPreviewActivity('<head>')), env.context)
  let runs = 0
  env.win.setInterval(() => (runs += 1), 10)
  env.send({ type: 'maek:preview-activity', active: false }, {})
  env.tick()
  assert.equal(runs, 1)
})

test('standalone (top-level) pages keep the native setInterval', () => {
  const env = createWindow({ embedded: false })
  const original = env.win.setInterval
  vm.runInContext(scriptOf(withPreviewActivity('<head>')), env.context)
  assert.equal(env.win.setInterval, original)
  assert.equal(env.posted.length, 0)
})
