// Electron main-process launcher for scripts/split-resize-ui.mjs.
//
// Loads the real app main bundle with an isolated profile and a workspace whose
// saved session holds split views with an HTML page. Separators and the sidebar
// resizer are dragged with CDP Input.dispatchMouseEvent, which hit-tests like a
// real mouse and routes into out-of-process page frames. webContents.sendInputEvent
// skips that routing and cannot see the bug this guards against.

const { app } = require('electron')
const fs = require('node:fs')

const config = JSON.parse(fs.readFileSync(process.env.MAEK_SPLIT_RESIZE_CONFIG, 'utf8'))
app.setPath('userData', config.profileDir)
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
app.commandLine.appendSwitch('disable-renderer-backgrounding')

const result = { checks: [] }
let finished = false
function finish(error) {
  if (finished) return
  finished = true
  if (error) result.error = String(error?.stack ?? error)
  fs.writeFileSync(config.resultPath, JSON.stringify(result, null, 2))
  app.exit(0)
}
setTimeout(() => finish('timeout'), config.timeoutMs).unref?.()

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const check = (name, pass, detail) => result.checks.push({ name, pass: Boolean(pass), detail })

async function runScenarios(win) {
  const wc = win.webContents
  const run = (fn, ...args) =>
    wc.executeJavaScript(`(${fn.toString()})(...${JSON.stringify(args)})`)
  win.setSize(1300, 860)
  for (let i = 0; i < 200; i++) {
    if (await run(() => document.querySelectorAll('[data-tab-id]').length > 0)) break
    await sleep(100)
  }
  await sleep(800)

  const debug = wc.debugger
  if (!debug.isAttached()) debug.attach('1.3')
  // CDP often never acks mouse events here although they are delivered, so each
  // call is raced; the checks below judge what the page did, not the acks.
  const mouse = (type, x, y, buttons) =>
    Promise.race([
      debug.sendCommand('Input.dispatchMouseEvent', {
        type,
        x,
        y,
        button: type === 'mouseMoved' && !buttons ? 'none' : 'left',
        buttons,
        clickCount: type === 'mouseMoved' ? 0 : 1
      }),
      sleep(300)
    ])

  const frameState = () =>
    run(() =>
      [...document.querySelectorAll('iframe')]
        .filter((frame) => getComputedStyle(frame).visibility !== 'hidden')
        .map((frame) => getComputedStyle(frame).pointerEvents)
    )
  const separator = () =>
    run(() => {
      const element = document.querySelector('#editor-content-area [data-separator]')
      if (!element) return null
      const rect = element.getBoundingClientRect()
      return {
        x: Math.round(rect.left + rect.width / 2),
        y: Math.round(rect.top + rect.height / 2),
        state: element.getAttribute('data-separator')
      }
    })
  const activate = async (viewId) => {
    await run((id) => document.querySelector(`[data-tab-id="${id}"]`)?.click(), viewId)
    for (let i = 0; i < 50; i++) {
      if (await separator()) break
      await sleep(100)
    }
    await sleep(1500)
  }

  /** Drags from the handle center by (dx, dy) in four steps; returns the move and mid-drag frame state. */
  const drag = async (start, dx, dy, position) => {
    await mouse('mouseMoved', start.x, start.y, 0)
    await sleep(80)
    await mouse('mousePressed', start.x, start.y, 1)
    await sleep(80)
    for (let i = 1; i <= 4; i++) {
      await mouse('mouseMoved', start.x + (dx * i) / 4, start.y + (dy * i) / 4, 1)
      await sleep(16)
    }
    await sleep(100)
    const during = await frameState()
    await mouse('mouseReleased', start.x + dx, start.y + dy, 0)
    await sleep(400)
    const after = await position()
    return { after, during, frames: await frameState() }
  }

  for (const view of config.views) {
    await activate(view.id)
    const first = await separator()
    if (!first) {
      check(`${view.label}: separator present`, false, 'no separator')
      continue
    }
    const axis = view.direction === 'row' ? 'x' : 'y'
    const frameCount = (await frameState()).length
    check(
      `${view.label}: page frame shown`,
      frameCount === view.frames,
      `${frameCount} visible frames`
    )
    for (const sign of [1, -1]) {
      const start = await separator()
      const delta = sign * 150
      const moved = await drag(start, axis === 'x' ? delta : 0, axis === 'y' ? delta : 0, separator)
      const distance = Math.abs(moved.after[axis] - start[axis])
      const toward = sign === view.htmlSide ? 'toward the page' : 'away from the page'
      check(
        `${view.label}: separator moves ${view.htmlSide ? toward : sign > 0 ? 'forward' : 'back'}`,
        distance >= 100,
        `moved ${distance}px of ${Math.abs(delta)}`
      )
      if (view.frames) {
        check(
          `${view.label}: page frames ignore the pointer mid-drag`,
          moved.during.every((value) => value === 'none'),
          moved.during.join(',')
        )
        check(
          `${view.label}: page frames take the pointer after release`,
          moved.frames.every((value) => value === 'auto'),
          moved.frames.join(',')
        )
      }
    }
    if (view.frames) {
      const at = await separator()
      await mouse('mouseMoved', at.x, at.y, 0)
      await sleep(200)
      const hovered = await separator()
      const frames = await frameState()
      check(
        `${view.label}: hovering the separator keeps the page usable`,
        hovered.state === 'hover' && frames.every((value) => value === 'auto'),
        `separator=${hovered.state} frames=${frames.join(',')}`
      )
      await mouse('mouseMoved', at.x, 20, 0)
      await sleep(100)
    }
  }

  // Sidebar resizer with the HTML page right of it.
  await activate(config.sidebarView)
  const handle = await run(() => {
    const element = document.querySelector('[aria-label="Resize sidebar"]')
    const rect = element.getBoundingClientRect()
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) }
  })
  const slotLeft = () =>
    run(() => ({
      x: Math.round(document.querySelector('[data-preview-slot]').getBoundingClientRect().left)
    }))
  const before = await slotLeft()
  const moved = await drag(handle, 120, 0, slotLeft)
  const distance = moved.after.x - before.x
  check('sidebar: widens over the page', distance >= 100, `moved ${distance}px of 120`)
  check(
    'sidebar: page frames ignore the pointer mid-drag',
    moved.during.length > 0 && moved.during.every((value) => value === 'none'),
    moved.during.join(',')
  )
  check(
    'sidebar: page frames take the pointer after release',
    moved.frames.every((value) => value === 'auto') &&
      !(await run(() => Boolean(document.querySelector('[data-resize-dragging]')))),
    moved.frames.join(',')
  )

  // Exercise the actual separator limit with the Markdown and HTML toolbars.
  const leftHeader = (action, expand) =>
    run(
      (label, openToolbar) => {
        const bounds = document.querySelector('[data-preview-slot]').getBoundingClientRect()
        const header = [...document.querySelectorAll('[data-file-header]')].find((candidate) => {
          const rect = candidate.getBoundingClientRect()
          return (
            candidate.checkVisibility({ visibilityProperty: true }) &&
            Math.abs(rect.left - bounds.left) < 1 &&
            Math.abs(rect.width - bounds.width) < 1 &&
            Math.abs(rect.top - bounds.top) < 1
          )
        })
        if (!header) return null
        const more = header.querySelector('[aria-label="File actions"]')
        if (openToolbar) more?.click()
        const withinHeader = (button) => {
          if (!button?.checkVisibility()) return false
          const rect = button.getBoundingClientRect()
          return rect.width >= 24 && rect.left >= bounds.left && rect.right <= bounds.right
        }
        const toolbarButtons = [...header.querySelectorAll('.file-header-toolbar button')].filter(
          (button) => button.checkVisibility()
        )
        return {
          width: bounds.width,
          height: header.getBoundingClientRect().height,
          more: withinHeader(more),
          paneActions: withinHeader(header.querySelector('[aria-label="Pane actions"]')),
          action: withinHeader(header.querySelector(`[aria-label="${label}"]`)),
          toolbarFits: toolbarButtons.every(withinHeader),
          scrollWidth: header.scrollWidth
        }
      },
      action,
      expand
    )
  for (const [id, action] of [
    ['v-note-note', 'Show 1 property'],
    ['v-html-note', 'Reload HTML preview']
  ]) {
    await activate(id)
    const start = await separator()
    const left = await slotLeft()
    await drag(start, left.x + 40 - start.x, 0, separator)
    const collapsed = await leftHeader(action, false)
    await leftHeader(action, true)
    await sleep(100)
    const expanded = await leftHeader(action, false)
    check(
      `${id}: file and pane action buttons fit at the separator limit`,
      collapsed?.width === 120 &&
        collapsed.height === 32 &&
        collapsed.more &&
        collapsed.paneActions &&
        !collapsed.action &&
        expanded?.action &&
        expanded.toolbarFits &&
        expanded.scrollWidth <= expanded.width,
      JSON.stringify({ collapsed, expanded })
    )
  }
}

let started = false
app.on('browser-window-created', (_event, win) => {
  // The first window can close while the workspace window opens; start on a live one.
  win.webContents.on('did-finish-load', () =>
    setTimeout(() => {
      if (started || win.isDestroyed()) return
      started = true
      runScenarios(win).then(() => finish(), finish)
    }, 2500)
  )
})

require(config.mainEntry)
