// Electron main-process launcher for scripts/resize-performance.mjs.
//
// Loads the real app main bundle with an isolated userData profile, waits for
// the first window, runs the configured scenarios through native window sizing
// and real input events, and writes one JSON result. The run owns exactly one
// page load: any later navigation or reload invalidates the result instead of
// starting a second measurement.

const { app, screen, ipcMain, contentTracing } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const config = JSON.parse(fs.readFileSync(process.env.MAEK_PERF_CONFIG, 'utf8'))
app.setPath('userData', config.profileDir)
// Keep frames running if the window is covered or the screen locks during a
// long run. No effect while the window is visible.
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
app.commandLine.appendSwitch('disable-renderer-backgrounding')

const result = {
  valid: true,
  invalidReasons: [],
  scenarios: {},
  checks: [],
  progress: [],
  environment: {},
  startedAt: Date.now()
}
let owned = false
let finished = false

function invalidate(reason) {
  result.valid = false
  if (!result.invalidReasons.includes(reason)) result.invalidReasons.push(reason)
}

function finish() {
  if (finished) return
  finished = true
  result.finishedAt = Date.now()
  fs.writeFileSync(config.resultPath, JSON.stringify(result, null, 2))
  app.exit(0)
}

const hardTimeout = setTimeout(() => {
  invalidate('timeout')
  finish()
}, config.timeoutMs)
hardTimeout.unref?.()

// Count preview source reads per file so cache release can be verified from
// the outside. Wraps the real handler; behaviour is unchanged.
const previewReads = new Map()
const originalHandle = ipcMain.handle.bind(ipcMain)
ipcMain.handle = (channel, handler) =>
  originalHandle(
    channel,
    channel === 'fs:file:readPreviewSource'
      ? (event, request, ...rest) => {
          const filePath = String(request?.filePath ?? '')
          previewReads.set(filePath, (previewReads.get(filePath) ?? 0) + 1)
          return handler(event, request, ...rest)
        }
      : handler
  )
const readsOf = (name) =>
  [...previewReads]
    .filter(([file]) => file.endsWith(`/${name}`))
    .reduce((sum, [, count]) => sum + count, 0)

// Main-thread task time and presented frames from a Chromium trace of the
// renderer, independent of the CDP metrics above.
function summarizeTrace(tracePath) {
  const { traceEvents } = JSON.parse(fs.readFileSync(tracePath, 'utf8'))
  const threadNames = new Map()
  for (const event of traceEvents)
    if (event.ph === 'M' && event.name === 'thread_name')
      threadNames.set(`${event.pid}:${event.tid}`, event.args.name)
  const rendererMain = new Set(
    [...threadNames].filter(([, name]) => name === 'CrRendererMain').map(([key]) => key)
  )
  let taskMs = 0
  let longTasks = 0
  let maxTaskMs = 0
  let frames = 0
  for (const event of traceEvents) {
    const key = `${event.pid}:${event.tid}`
    if (
      event.ph === 'X' &&
      rendererMain.has(key) &&
      (event.name === 'ThreadControllerImpl::RunTask' || event.name === 'RunTask')
    ) {
      const ms = (event.dur ?? 0) / 1000
      taskMs += ms
      if (ms > 50) longTasks += 1
      maxTaskMs = Math.max(maxTaskMs, ms)
    }
    if (event.name === 'Display::DrawAndSwap' && (event.ph === 'X' || event.ph === 'B')) frames += 1
  }
  return {
    taskMs: Number(taskMs.toFixed(1)),
    longTasks,
    maxTaskMs: Number(maxTaskMs.toFixed(1)),
    frames,
    file: path.basename(tracePath)
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Counts committed renders per component name. Installed only for the separate
// instrumented run so timing runs carry no React hook overhead.
const REACT_HOOK = `(() => {
  const counts = new Map(); let mounts = 0;
  const nameOf = (type) => {
    if (!type) return null;
    if (typeof type === 'function') return type.displayName || type.name || null;
    if (typeof type === 'object') return type.displayName || nameOf(type.type) || nameOf(type.render);
    return null;
  };
  const isComponent = (fiber) => fiber.tag === 0 || fiber.tag === 1 || fiber.tag === 11 || fiber.tag === 14 || fiber.tag === 15;
  const visit = (rootFiber) => {
    const stack = [rootFiber];
    while (stack.length) {
      const fiber = stack.pop(); const previous = fiber.alternate;
      if (isComponent(fiber)) {
        if (!previous) mounts += 1;
        else if (fiber.flags & 1) { const name = nameOf(fiber.type) || 'Anonymous'; counts.set(name, (counts.get(name) || 0) + 1); }
      }
      if (previous && previous.child === fiber.child) continue;
      for (let child = fiber.child; child; child = child.sibling) stack.push(child);
    }
  };
  const existing = window.__REACT_DEVTOOLS_GLOBAL_HOOK__;
  const hook = existing || { renderers: new Map(), supportsFiber: true, isDisabled: false,
    inject(renderer) { const id = this.renderers.size + 1; this.renderers.set(id, renderer); return id; },
    onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, checkDCE() {} };
  const previousCommit = hook.onCommitFiberRoot;
  hook.onCommitFiberRoot = function (id, root, ...rest) {
    try { visit(root.current); } catch {}
    return previousCommit ? previousCommit.call(this, id, root, ...rest) : undefined;
  };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = hook;
  window.__reactRenderCounts = {
    reset() { counts.clear(); mounts = 0; },
    snapshot() { return { mounts, components: Object.fromEntries([...counts].sort((a, b) => b[1] - a[1])) }; }
  };
})();`

// Page-side helpers: frame counting, long tasks, and structure counters.
const PAGE_HELPERS = `(() => {
  if (window.__perf) return true;
  window.__perf = {
    begin() {
      this.frames = 0; this.longTasks = []; this.running = true;
      const tick = () => { if (!this.running) return; this.frames += 1; requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      try { this.observer = new PerformanceObserver((list) => { for (const entry of list.getEntries()) this.longTasks.push(entry.duration); }); this.observer.observe({ type: 'longtask' }); } catch {}
      window.__MAEK_TREE_STATS__ = { root: 0, list: 0, update: 0 };
      window.__reactRenderCounts?.reset();
    },
    end() {
      this.running = false; this.observer?.disconnect();
      const longTaskMs = this.longTasks.reduce((sum, value) => sum + value, 0);
      return { rafFrames: this.frames, longTaskCount: this.longTasks.length, longTaskMs,
        maxLongTaskMs: this.longTasks.length ? Math.max(...this.longTasks) : 0,
        tree: { ...window.__MAEK_TREE_STATS__ }, renders: window.__reactRenderCounts?.snapshot() ?? null };
    }
  };
  return true;
})()`

const step = (label) => result.progress.push({ label, at: Date.now() - result.startedAt })

function withTimeout(promise, ms, label) {
  let timer
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timed out: ${label}`)), ms)
    })
  ]).finally(() => clearTimeout(timer))
}

function nextLoad(wc) {
  return new Promise((resolve, reject) => {
    const done = () => {
      wc.off('did-fail-load', failed)
      resolve()
    }
    const failed = (_event, code, description, url, isMainFrame) => {
      if (!isMainFrame) return
      wc.off('did-finish-load', done)
      reject(new Error(`Load failed (${code} ${description}) ${url}`))
    }
    wc.once('did-finish-load', done)
    wc.on('did-fail-load', failed)
  })
}

async function run(win) {
  const wc = win.webContents
  wc.setBackgroundThrottling(false)
  step('window created')
  await withTimeout(nextLoad(wc), 60000, 'first page load')
  step('first load')
  const dbg = wc.debugger
  dbg.attach('1.3')
  const cdp = (method, params) => dbg.sendCommand(method, params)

  if (config.reactCounts) {
    await cdp('Page.enable')
    await cdp('Page.addScriptToEvaluateOnNewDocument', { source: REACT_HOOK })
    const reloaded = nextLoad(wc)
    wc.reload()
    await withTimeout(reloaded, 60000, 'instrumented reload')
    step('instrumented reload')
  }

  // From here on the page load is owned by this run.
  wc.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) invalidate('page navigated or reloaded during measurement')
  })
  wc.on('render-process-gone', () => invalidate('renderer crashed'))
  const consoleMessages = []
  wc.on('console-message', (event) => consoleMessages.push(String(event.message ?? '')))

  const js = (source) =>
    withTimeout(wc.executeJavaScript(source, true), 30000, `page script ${source.slice(0, 60)}`)
  const frame = () =>
    js(
      'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))'
    )

  async function waitFor(expression, label, timeoutMs = 60000) {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (await js(`Boolean(${expression})`).catch(() => false)) return
      await sleep(150)
    }
    throw new Error(`Timed out waiting for ${label}`)
  }

  await cdp('Performance.enable')
  if (config.deviceScaleFactor) {
    // Emulated pixel ratio for Retina checks on a non-Retina display.
    await cdp('Emulation.setDeviceMetricsOverride', {
      width: 0,
      height: 0,
      deviceScaleFactor: config.deviceScaleFactor,
      mobile: false
    })
  }
  const display = screen.getDisplayMatching(win.getBounds())
  result.environment = {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    scaleFactor: display.scaleFactor,
    displayFrequency: display.displayFrequency,
    windowBounds: win.getBounds(),
    gpuFeatureStatus: app.getGPUFeatureStatus(),
    rendererUrl: wc.getURL().startsWith('http') ? 'dev-server' : 'file'
  }

  win.setBounds({ x: 40, y: 40, width: config.window.width, height: config.window.height })
  await waitFor(`document.querySelector('[aria-label="Resize sidebar"]')`, 'sidebar')
  await waitFor(`document.querySelectorAll('[data-file-node]').length > 0`, 'file tree rows')
  if (config.document.endsWith('.md')) {
    const deadline = Date.now() + 60000
    while (!(await js(`Boolean(document.querySelector('.ProseMirror p'))`).catch(() => false))) {
      if (Date.now() > deadline) throw new Error('Timed out waiting for editor document')
      await sleep(20)
    }
    // Page time from navigation start to the first rendered paragraph.
    result.firstDocumentMs = await js('performance.now()')
  }
  await js(PAGE_HELPERS)
  step('app ready')
  await sleep(config.settleMs)

  async function metrics() {
    const { metrics: list } = await cdp('Performance.getMetrics')
    return Object.fromEntries(list.map((entry) => [entry.name, entry.value]))
  }

  async function measure(name, body) {
    if (!config.scenarios.includes(name)) return
    step(`scenario ${name}`)
    await js(PAGE_HELPERS)
    await frame()
    await sleep(250)
    let painted = 0
    const countFrame = () => {
      painted += 1
    }
    wc.beginFrameSubscription(false, countFrame)
    if (config.cpuProfile) {
      await cdp('Profiler.enable')
      await cdp('Profiler.setSamplingInterval', { interval: 100 })
      await cdp('Profiler.start')
    }
    if (config.trace) {
      await contentTracing.startRecording({
        included_categories: [
          'devtools.timeline',
          'toplevel',
          'viz',
          'benchmark',
          'disabled-by-default-devtools.timeline.frame'
        ]
      })
    }
    const before = await metrics()
    await js('window.__perf.begin()')
    const startedAt = performance.now()
    const details = (await body()) ?? {}
    await frame()
    await sleep(200)
    const wallMs = performance.now() - startedAt
    const page = await js('window.__perf.end()')
    const after = await metrics()
    wc.endFrameSubscription()
    if (config.cpuProfile) {
      const { profile } = await cdp('Profiler.stop')
      fs.writeFileSync(
        path.join(
          path.dirname(config.resultPath),
          `${path.basename(config.resultPath, '.json')}-${name}.cpuprofile`
        ),
        JSON.stringify(profile)
      )
    }
    let trace = null
    if (config.trace) {
      const tracePath = await contentTracing.stopRecording(
        path.join(
          path.dirname(config.resultPath),
          `${path.basename(config.resultPath, '.json')}-${name}.trace.json`
        )
      )
      trace = summarizeTrace(tracePath)
    }
    const delta = (key) => ((after[key] ?? 0) - (before[key] ?? 0)) * 1000
    result.scenarios[name] = {
      wallMs,
      scriptMs: delta('ScriptDuration'),
      taskMs: delta('TaskDuration'),
      layoutMs: delta('LayoutDuration'),
      recalcStyleMs: delta('RecalcStyleDuration'),
      layoutCount: (after.LayoutCount ?? 0) - (before.LayoutCount ?? 0),
      paintedFrames: painted,
      trace,
      ...page,
      ...details
    }
  }

  const sidebarWidth = () =>
    js(
      `Math.round(document.querySelector('[aria-label="Resize sidebar"]')?.parentElement.getBoundingClientRect().width ?? -1)`
    )
  const savedLayout = () => {
    try {
      const stored = JSON.parse(
        fs.readFileSync(path.join(config.profileDir, 'maeknote-app-config.json'), 'utf8')
      )
      return stored.appSettings?.layout ?? null
    } catch {
      return null
    }
  }
  const check = (ok, name, detail) => {
    result.checks.push({ name, ok: Boolean(ok), detail })
    if (!ok) invalidate(`check failed: ${name}`)
  }

  // Native window resize with a fixed sidebar width (300px fits every step).
  await measure('viewport', async () => {
    const { height } = config.window
    const widths = []
    for (let index = 0; index < config.viewportSteps; index += 1) {
      const phase = index / (config.viewportSteps - 1)
      widths.push(Math.round(1400 - 500 * Math.sin(phase * Math.PI)))
    }
    const before = await sidebarWidth()
    for (const width of widths) {
      win.setSize(width, height)
      await frame()
    }
    const after = await sidebarWidth()
    check(before === after, 'viewport resize keeps fixed sidebar width', { before, after })
    return { steps: widths.length }
  })

  async function separatorCenter(selector) {
    return js(
      `(() => { const rect = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return rect ? { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) } : null })()`
    )
  }

  async function drag(start, positions, intervalMs) {
    wc.sendInputEvent({ type: 'mouseMove', x: start.x, y: start.y })
    wc.sendInputEvent({ type: 'mouseDown', x: start.x, y: start.y, button: 'left', clickCount: 1 })
    for (const x of positions) {
      wc.sendInputEvent({
        type: 'mouseMove',
        x,
        y: start.y,
        button: 'left',
        modifiers: ['leftButtonDown']
      })
      await sleep(intervalMs)
    }
    const last = positions.at(-1)
    wc.sendInputEvent({ type: 'mouseUp', x: last, y: start.y, button: 'left', clickCount: 1 })
  }

  const dragPath = (from, to, count) =>
    Array.from({ length: count }, (_, index) => {
      const phase = index / (count - 1)
      // Out and back with a final segment that lands on `to`.
      return phase < 0.5
        ? Math.round(from + (to + 160 - from) * (phase * 2))
        : Math.round(to + 160 - 160 * ((phase - 0.5) * 2))
    })

  // Real pointer path: mouse events go through Chromium input handling, pointer
  // capture, and React's event system. Two moves per 60Hz frame.
  await measure('pointer', async () => {
    const start = await separatorCenter('[aria-label="Resize sidebar"]')
    const target = 420
    await drag(start, dragPath(start.x, target, config.pointerMoves), 8)
    await sleep(400)
    const rendered = await sidebarWidth()
    const saved = savedLayout()
    check(rendered === target, 'pointer drag lands on final width', { rendered, target })
    check(saved?.leftWidth === target, 'pointer drag persists final width', { saved, target })
    // Restore the original width for the next scenario.
    const back = await separatorCenter('[aria-label="Resize sidebar"]')
    await drag(back, [back.x - 40, back.x - 80, back.x - 120], 20)
    await sleep(300)
    return { target, rendered, savedWidth: saved?.leftWidth ?? null }
  })

  // Auxiliary: direct React handler calls, one per frame. Measures handler
  // computation without Chromium input dispatch; not a replacement for 'pointer'.
  await measure('handler', async () => {
    const calls = config.pointerMoves
    const output = await js(`(async () => {
      const element = document.querySelector('[aria-label="Resize sidebar"]');
      const key = Object.keys(element).find((name) => name.startsWith('__reactProps'));
      const start = Math.round(element.parentElement.getBoundingClientRect().width);
      const target = { hasPointerCapture: () => true, releasePointerCapture: () => {} };
      for (let index = 0; index < ${calls}; index += 1) {
        const props = document.querySelector('[aria-label="Resize sidebar"]')[key];
        props.onPointerMove({ clientX: start + 120 * Math.sin((index / ${calls - 1}) * Math.PI), pointerId: 1, currentTarget: target });
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      const props = document.querySelector('[aria-label="Resize sidebar"]')[key];
      props.onPointerUp({ pointerId: 1, currentTarget: target });
      return { start };
    })()`)
    return { calls, ...output }
  })

  // Internal split resize through react-resizable-panels.
  await measure('split', async () => {
    const selector = '#editor-content-area [role="separator"]'
    await waitFor(`document.querySelector(${JSON.stringify(selector)})`, 'split separator', 20000)
    const start = await separatorCenter(selector)
    await drag(start, dragPath(start.x, start.x - 120, config.pointerMoves), 8)
    await sleep(300)
    return {}
  })

  // Text input while measuring, for long-document regressions.
  await measure('typing', async () => {
    await js(
      `(() => { const editor = document.querySelector('.ProseMirror'); editor.focus(); const selection = getSelection(); selection.selectAllChildren(editor.querySelector('p') ?? editor); selection.collapseToEnd(); return true })()`
    )
    for (let index = 0; index < 40; index += 1) {
      wc.sendInputEvent({ type: 'char', keyCode: 'a' })
      await sleep(16)
    }
    await sleep(300)
    return { characters: 40 }
  })

  // Tree behaviour after geometry-only updates: folder toggle, selection
  // callback, inline edit, and file add/rename/delete from disk.
  await measure('tree', async () => {
    const rows = () =>
      js(
        `[...document.querySelectorAll('[data-file-node]')].map((node) => node.textContent.trim())`
      )
    const clickRow = (label) =>
      js(
        `(() => { const node = [...document.querySelectorAll('[data-file-node]')].find((row) => row.textContent.trim() === ${JSON.stringify(label)}); node?.click(); return Boolean(node) })()`
      )
    const waitRows = async (predicate, label) => {
      const deadline = Date.now() + 15000
      while (Date.now() < deadline) {
        if (predicate(await rows())) {
          check(true, label)
          return true
        }
        await sleep(150)
      }
      check(false, label, { rows: (await rows()).slice(0, 12) })
      return false
    }
    // Geometry-only updates first.
    for (const width of [1100, 1300, 1000, 1400]) {
      win.setSize(width, config.window.height)
      await frame()
    }
    const before = await rows()
    await clickRow('group-00')
    await waitRows(
      (list) => list.length > before.length && list.includes('folder-0000'),
      'folder expands after resize'
    )
    await clickRow('group-00')
    await waitRows((list) => !list.includes('folder-0000'), 'folder collapses after resize')

    win.setSize(1200, config.window.height)
    await frame()
    await clickRow('000-image.svg')
    const deadline = Date.now() + 10000
    let opened = false
    while (Date.now() < deadline && !opened) {
      opened = await js(`Boolean(document.querySelector('[data-tab-id$="/000-image.svg"]'))`)
      if (!opened) await sleep(150)
    }
    check(opened, 'selection callback opens the clicked file after resize')

    // Inline edit on the selected node, then cancel.
    await js(`document.querySelector('[role="tree"]')?.focus()`)
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Return' })
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Return' })
    await sleep(300)
    const editing = await js(`Boolean(document.querySelector('[data-file-node] input'))`)
    check(editing, 'inline edit starts after resize')
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
    await sleep(200)

    // Structural updates from disk.
    const added = path.join(config.workspace, '000-added.md')
    const renamed = path.join(config.workspace, '000-renamed.md')
    fs.writeFileSync(added, '# Added\n')
    await waitRows((list) => list.includes('000-added.md'), 'added file appears')
    fs.renameSync(added, renamed)
    await waitRows(
      (list) => list.includes('000-renamed.md') && !list.includes('000-added.md'),
      'renamed file updates'
    )
    fs.rmSync(renamed)
    await waitRows((list) => !list.includes('000-renamed.md'), 'deleted file disappears')
    return {}
  })

  // Editor behaviour on the heading fixture: rail jump, folds across edits,
  // and table grips following sidebar resizes.
  await measure('editor', async () => {
    const markerCount = await js(`document.querySelectorAll('.maek-heading-rail-marker').length`)
    check(markerCount === 301, 'heading rail lists every heading', { markerCount })

    await js(`document.querySelector('[aria-label="Jump to heading: Section 150"]').click()`)
    await sleep(300)
    const jump = await js(`(() => {
      const marker = document.querySelector('[aria-label="Jump to heading: Section 150"]');
      const heading = [...document.querySelectorAll('.ProseMirror h1, .ProseMirror h2, .ProseMirror h3')].find((node) => node.textContent.trim() === 'Section 150');
      const scroller = document.querySelector('.maek-editor-scroll');
      return { active: marker.dataset.active, offset: Math.round(heading.getBoundingClientRect().top - scroller.getBoundingClientRect().top) };
    })()`)
    check(
      jump.active === 'true' && Math.abs(jump.offset) < 80,
      'rail jump scrolls to heading and marks it active',
      jump
    )

    // Fold "Section 1" (h1), then edit above it; the fold must stay on it.
    const foldState = () =>
      js(`(() => {
        const heading = [...document.querySelectorAll('.ProseMirror h1')].find((node) => node.textContent.trim().startsWith('Section 1') && node.textContent.trim().length <= 'Section 1'.length + 2);
        return { state: heading?.querySelector('.maek-heading-toggle')?.dataset.state ?? null, text: heading?.textContent.trim() ?? null, hidden: document.querySelectorAll('.maek-collapsed-heading-content').length };
      })()`)
    await js(
      `(() => { const heading = [...document.querySelectorAll('.ProseMirror h1')].find((node) => node.textContent.trim() === 'Section 1'); heading.scrollIntoView(); heading.querySelector('.maek-heading-toggle').click(); return true })()`
    )
    await sleep(200)
    const folded = await foldState()
    check(
      folded.state === 'collapsed' && folded.hidden > 0,
      'heading fold hides its section',
      folded
    )
    await js(
      `(() => { const first = document.querySelector('.ProseMirror h1'); first.scrollIntoView(); const range = document.createRange(); range.setStart(first.firstChild, 1); range.collapse(true); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); document.querySelector('.ProseMirror').focus(); return true })()`
    )
    for (const key of ['Q', 'Q']) wc.sendInputEvent({ type: 'char', keyCode: key })
    await sleep(300)
    const afterEdit = await foldState()
    check(
      afterEdit.state === 'collapsed' &&
        afterEdit.text === 'Section 1' &&
        afterEdit.hidden === folded.hidden,
      'fold stays on its heading after an edit above it',
      afterEdit
    )
    await js(
      `[...document.querySelectorAll('.ProseMirror h1')].find((node) => node.textContent.trim() === 'Section 1').querySelector('.maek-heading-toggle').click()`
    )
    await sleep(150)

    // Table grips follow the table through a sidebar drag.
    await js(
      `(() => { const cell = document.querySelector('.ProseMirror table.maek-table td'); cell.scrollIntoView({ block: 'center' }); cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); return true })()`
    )
    await sleep(300)
    const gripOffset = () =>
      js(`(() => {
        const table = document.querySelector('.ProseMirror table.maek-table');
        const tableRect = table.getBoundingClientRect();
        const container = [...document.querySelectorAll('.maek-table-grip-container')].find((element) => Math.abs(element.getBoundingClientRect().top - tableRect.top) < 2) ?? null;
        if (!container) return null;
        const rect = container.getBoundingClientRect();
        return { dx: Math.round(rect.left - tableRect.left), dw: Math.round(rect.width - tableRect.width), visible: container.classList.contains('visible') };
      })()`)
    const beforeDrag = await gripOffset()
    check(
      beforeDrag?.visible && beforeDrag.dx === 0 && beforeDrag.dw === 0,
      'table grip is aligned',
      beforeDrag
    )
    const start = await separatorCenter('[aria-label="Resize sidebar"]')
    await drag(start, [start.x + 40, start.x + 80, start.x + 120], 30)
    await sleep(400)
    const afterDrag = await gripOffset()
    check(
      afterDrag && afterDrag.dx === 0 && afterDrag.dw === 0,
      'table grip follows sidebar resize',
      afterDrag
    )
    const back = await separatorCenter('[aria-label="Resize sidebar"]')
    await drag(back, [back.x - 40, back.x - 80, back.x - 120], 30)
    await sleep(300)
    return {}
  })

  const PDF_STATS = `(() => {
    const canvases = [...document.querySelectorAll('canvas')];
    const pages = document.querySelectorAll('[data-pdf-page]').length || null;
    const rendered = [...document.querySelectorAll('[data-pdf-page]')].filter((page) => page.querySelector('canvas')?.width > 0).map((page) => Number(page.dataset.pdfPage));
    const backingBytes = canvases.reduce((sum, canvas) => sum + canvas.width * canvas.height * 4, 0);
    const input = document.querySelector('input[aria-label="Current page"]');
    return { rendered, canvases: canvases.length, nonEmptyCanvases: canvases.filter((canvas) => canvas.width > 0).length, pages, backingBytes, pageInput: input?.value ?? null };
  })()`
  const heap = async () => {
    await cdp('HeapProfiler.collectGarbage')
    await sleep(100)
    await cdp('HeapProfiler.collectGarbage')
    const usage = await cdp('Runtime.getHeapUsage')
    return usage.usedSize
  }
  const workerCount = async () => {
    const { targetInfos } = await cdp('Target.getTargets')
    return targetInfos.filter((info) => info.type === 'worker').length
  }

  // PDF virtualization and retained preview lifetime.
  await measure('pdf', async () => {
    await waitFor(`document.querySelector('canvas')?.width > 0`, 'pdf canvas', 30000)
    await sleep(800)
    const scroller = `document.querySelector('[data-pdf-page], canvas')?.closest('.overflow-auto')`
    const initial = await js(PDF_STATS)
    const textSpans = await js(
      `document.querySelector('[data-pdf-page="1"] .select-text')?.querySelectorAll('span').length ?? 0`
    )
    check(textSpans > 0, 'text layer renders selectable text', { textSpans })

    // Jump to the last page through the page number input.
    const lastPage = initial.pages ?? initial.canvases
    await js(
      `(() => { const input = document.querySelector('input[aria-label="Current page"]'); input.focus(); const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(input, String(${lastPage})); input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true })()`
    )
    await sleep(1500)
    const atEnd = await js(PDF_STATS)
    const lastVisible = await js(
      `(() => { const page = document.querySelector('[data-pdf-page="${lastPage}"]'); const box = ${scroller}.getBoundingClientRect(); const rect = page?.getBoundingClientRect(); return Boolean(rect && rect.bottom > box.top && rect.top < box.bottom && page.querySelector('canvas')?.width > 0) })()`
    )
    check(lastVisible, 'page input jumps to the last page and renders it', atEnd)

    // Zoom keeps a bounded canvas count and re-renders at the new scale.
    const zoomProbe = `(() => { const page = document.querySelector('[data-pdf-page="${lastPage}"]'); const canvas = page?.querySelector('canvas'); return { box: Math.round(page?.querySelector('.relative').getBoundingClientRect().width ?? 0), pixels: canvas?.width ?? 0 } })()`
    const zoomBefore = await js(zoomProbe)
    await js(`document.querySelector('[aria-label="Zoom in"]').click()`)
    await sleep(1200)
    const zoomAfter = await js(zoomProbe)
    const zoomed = await js(PDF_STATS)
    // Pixel width may stay flat for pages at the canvas pixel cap.
    check(
      zoomAfter.box > zoomBefore.box &&
        zoomAfter.pixels >= zoomBefore.pixels &&
        zoomAfter.pixels > 0,
      'zoom re-renders the visible page at the new scale',
      { zoomBefore, zoomAfter }
    )

    // Fast scroll: sample the live canvas count, then check that only the final
    // window is rendered and no render error surfaced.
    let maxCanvases = 0
    for (let step = 0; step <= 30; step += 1) {
      const live = await js(
        `(() => { const element = ${scroller}; element.scrollTop = element.scrollHeight * ${step / 30} * 0.98; return document.querySelectorAll('[data-pdf-page] canvas').length })()`
      )
      maxCanvases = Math.max(maxCanvases, live)
      await sleep(20)
    }
    await sleep(1500)
    const settled = await js(
      `(() => { const box = ${scroller}.getBoundingClientRect(); const visible = [...document.querySelectorAll('[data-pdf-page]')].filter((page) => { const rect = page.getBoundingClientRect(); return rect.bottom > box.top && rect.top < box.bottom }).map((page) => Number(page.dataset.pdfPage)); return { visible, error: Boolean(document.querySelector('[data-pdf-page]') === null) } })()`
    )
    const afterScroll = await js(PDF_STATS)
    const expectedMin = Math.max(1, Math.min(...settled.visible) - 1)
    const expectedMax = Math.min(lastPage, Math.max(...settled.visible) + 1)
    check(maxCanvases <= 6, 'fast scroll keeps canvas count bounded', { maxCanvases })
    check(
      !settled.error &&
        afterScroll.rendered.every((page) => page >= expectedMin && page <= expectedMax) &&
        settled.visible.every((page) => afterScroll.rendered.includes(page)),
      'after fast scroll only visible pages and neighbours are rendered',
      { visible: settled.visible, rendered: afterScroll.rendered }
    )

    const heapStart = await heap()
    const workersStart = await workerCount()
    const tabSelector = (name) => `[data-tab-id$=${JSON.stringify('/' + name)}]`
    await js(`document.querySelector('[data-pdf-page="${lastPage}"]').scrollIntoView()`)
    await sleep(800)
    const scrollTopBefore = await js(`${scroller}?.scrollTop ?? 0`)
    const roundTrips = []
    for (let index = 0; index < config.roundTrips; index += 1) {
      await js(
        `document.querySelector(${JSON.stringify(tabSelector(config.companionDocument))})?.click()`
      )
      await sleep(250)
      const hidden = await js(PDF_STATS)
      await js(`document.querySelector(${JSON.stringify(tabSelector(config.document))})?.click()`)
      await sleep(500)
      const shown = await js(PDF_STATS)
      roundTrips.push({ hidden, shown })
    }
    const scrollTopAfter = await js(`${scroller}?.scrollTop ?? 0`)
    const heapEnd = await heap()
    const workersEnd = await workerCount()
    const last = roundTrips.at(-1)
    return {
      initial,
      atEnd,
      zoomed,
      heapStart,
      heapEnd,
      workersStart,
      workersEnd,
      scrollTopBefore,
      scrollTopAfter,
      roundTrips: roundTrips.length,
      lastHidden: last?.hidden,
      lastShown: last?.shown
    }
  })

  // Page jump right after opening, while page sizes are still being read.
  await measure('pdf-jump', async () => {
    await waitFor(`document.querySelector('canvas')?.width > 0`, 'pdf canvas', 30000)
    // Slow the renderer so background size reads overlap the smooth scroll.
    await cdp('Emulation.setCPUThrottlingRate', { rate: 6 })
    const last = await js(`document.querySelectorAll('[data-pdf-page]').length`)
    await js(
      `(() => { const input = document.querySelector('input[aria-label="Current page"]'); input.focus(); const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(input, String(${last})); input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true })()`
    )
    await sleep(4000)
    const landed = await js(
      `(() => { const page = document.querySelector('[data-pdf-page="${last}"]'); const box = page.closest('.overflow-auto').getBoundingClientRect(); const rect = page.getBoundingClientRect(); return { top: Math.round(rect.top - box.top), bottom: Math.round(rect.bottom - box.top), height: Math.round(box.height), rendered: page.querySelector('canvas')?.width > 0, input: document.querySelector('input[aria-label="Current page"]').value } })()`
    )
    check(
      landed.rendered &&
        landed.top < landed.height &&
        landed.bottom > 0 &&
        landed.input === String(last),
      'page jump during size loading reaches the last page',
      landed
    )
    return { landed }
  })

  // Mixed page sizes: the page at the top of the viewport stays in place while
  // exact sizes replace the first-page estimate.
  await measure('pdf-mixed', async () => {
    await waitFor(`document.querySelector('canvas')?.width > 0`, 'pdf canvas', 30000)
    await sleep(1500)
    const sizes = await js(
      `[...document.querySelectorAll('[data-pdf-page] .relative')].slice(0, 4).map((element) => [Math.round(element.getBoundingClientRect().width), Math.round(element.getBoundingClientRect().height)])`
    )
    const distinct = new Set(sizes.map((size) => size.join('x'))).size
    check(distinct === 4, 'mixed page sizes are reflected', { sizes })

    // Scroll to page 20 and record its offset; it must not move while sizes settle.
    const scroller = `document.querySelector('[data-pdf-page]').closest('.overflow-auto')`
    await js(`document.querySelector('[data-pdf-page="20"]').scrollIntoView()`)
    await sleep(800)
    const offsetOf = () =>
      js(
        `Math.round(document.querySelector('[data-pdf-page="20"]').getBoundingClientRect().top - ${scroller}.getBoundingClientRect().top)`
      )
    const before = await offsetOf()
    await sleep(800)
    const after = await offsetOf()
    check(Math.abs(after - before) <= 1, 'scroll anchor holds on mixed sizes', { before, after })

    const ratio = await js(
      `(() => { const canvas = document.querySelector('[data-pdf-page="20"] canvas'); return canvas ? canvas.width / canvas.getBoundingClientRect().width : 0 })()`
    )
    const expected = await js('window.devicePixelRatio')
    check(Math.abs(ratio - expected) < 0.05, 'canvas backing matches device pixel ratio', {
      ratio,
      expected
    })
    const text = await js(
      `(() => { const layer = document.querySelector('[data-pdf-page="20"] .select-text'); const page = layer?.parentElement.getBoundingClientRect(); const rect = layer?.getBoundingClientRect(); return { spans: layer?.querySelectorAll('span').length ?? 0, layer: rect && [Math.round(rect.width), Math.round(rect.height)], page: page && [Math.round(page.width), Math.round(page.height)] } })()`
    )
    check(
      text.spans > 0 &&
        Math.abs(text.layer[0] - text.page[0]) < 2 &&
        Math.abs(text.layer[1] - text.page[1]) < 2,
      'text layer matches page box',
      text
    )
    // "Page 20" is drawn at 28pt with its baseline 80pt below the page top and
    // 56pt from the left edge (see perfFixtures.mjs). Its span must cover it.
    const title = await js(`(() => {
      const page = document.querySelector('[data-pdf-page="20"] .relative');
      const span = [...page.querySelectorAll('.select-text span')].find((node) => node.textContent === 'Page 20');
      const box = page.getBoundingClientRect(); const rect = span?.getBoundingClientRect();
      const zoom = box.width / 420;
      return rect ? { left: (rect.left - box.left) / zoom, top: (rect.top - box.top) / zoom, bottom: (rect.bottom - box.top) / zoom, width: rect.width / zoom } : null;
    })()`)
    check(
      title &&
        Math.abs(title.left - 56) < 3 &&
        title.bottom > 70 &&
        title.bottom < 92 &&
        title.top > 40 &&
        title.width > 60 &&
        title.width < 140,
      'text layer span aligns with drawn text',
      title
    )
    // Real mouse drag across the title selects its text.
    const spanBox = await js(
      `(() => { const span = [...document.querySelectorAll('[data-pdf-page="20"] .select-text span')].find((node) => node.textContent === 'Page 20'); const rect = span.getBoundingClientRect(); return { x1: Math.round(rect.left + 2), x2: Math.round(rect.right - 2), y: Math.round(rect.top + rect.height / 2) } })()`
    )
    await js('getSelection().removeAllRanges()')
    wc.sendInputEvent({ type: 'mouseMove', x: spanBox.x1, y: spanBox.y })
    wc.sendInputEvent({
      type: 'mouseDown',
      x: spanBox.x1,
      y: spanBox.y,
      button: 'left',
      clickCount: 1
    })
    for (let step = 1; step <= 6; step += 1) {
      wc.sendInputEvent({
        type: 'mouseMove',
        x: Math.round(spanBox.x1 + ((spanBox.x2 - spanBox.x1) * step) / 6),
        y: spanBox.y,
        button: 'left',
        modifiers: ['leftButtonDown']
      })
      await sleep(16)
    }
    wc.sendInputEvent({
      type: 'mouseUp',
      x: spanBox.x2,
      y: spanBox.y,
      button: 'left',
      clickCount: 1
    })
    await sleep(100)
    const selected = await js('getSelection().toString()')
    check(selected.includes('age 2'), 'mouse drag selects PDF text', { selected })
    return { sizes, ratio }
  })

  // Live ArrayBuffer backing stores and canvas elements after GC, read from a
  // heap snapshot so buffers in every JavaScript world (the preload's isolated
  // world holds IPC results) and detached canvases are included. The app needs
  // no debug hooks.
  async function heapSnapshotSummary() {
    const chunks = []
    const onChunk = (_event, method, params) => {
      if (method === 'HeapProfiler.addHeapSnapshotChunk') chunks.push(params.chunk)
    }
    dbg.on('message', onChunk)
    try {
      await cdp('HeapProfiler.takeHeapSnapshot', {
        reportProgress: false,
        captureNumericValue: false
      })
    } finally {
      dbg.off('message', onChunk)
    }
    const snapshot = JSON.parse(chunks.join(''))
    const fields = snapshot.snapshot.meta.node_fields
    const types = snapshot.snapshot.meta.node_types[0]
    const width = fields.length
    const typeIndex = fields.indexOf('type')
    const nameIndex = fields.indexOf('name')
    const sizeIndex = fields.indexOf('self_size')
    const detachedIndex = fields.indexOf('detachedness')
    const { nodes, strings } = snapshot
    // objectBytes: JS objects, arrays, strings, and closures. Unlike the V8
    // used size, it leaves out compiled code, which grows while the JIT warms up.
    const summary = { bufferBytes: 0, buffers: 0, canvases: 0, detachedCanvases: 0, objectBytes: 0 }
    const objectTypes = new Set([
      'object',
      'array',
      'string',
      'closure',
      'concatenated string',
      'sliced string'
    ])
    for (let offset = 0; offset < nodes.length; offset += width) {
      const type = types[nodes[offset + typeIndex]]
      const name = strings[nodes[offset + nameIndex]]
      if (objectTypes.has(type)) summary.objectBytes += nodes[offset + sizeIndex]
      if (type === 'native' && /ArrayBufferData|BackingStore/.test(name)) {
        summary.buffers += 1
        summary.bufferBytes += nodes[offset + sizeIndex]
      } else if (/(^|\s)HTMLCanvasElement$/.test(name) && type === 'native') {
        summary.canvases += 1
        if (
          name.startsWith('Detached') ||
          (detachedIndex !== -1 && nodes[offset + detachedIndex] === 2)
        )
          summary.detachedCanvases += 1
      }
    }
    return summary
  }

  async function liveObjects() {
    await cdp('HeapProfiler.collectGarbage')
    await sleep(100)
    await cdp('HeapProfiler.collectGarbage')
    const summary = await heapSnapshotSummary()
    const canvasBytes = await js(
      `[...document.querySelectorAll('canvas')].reduce((sum, canvas) => sum + canvas.width * canvas.height * 4, 0)`
    )
    const { usedSize } = await cdp('Runtime.getHeapUsage')
    return {
      heap: usedSize,
      objectBytes: summary.objectBytes,
      buffers: { count: summary.buffers, bytes: summary.bufferBytes },
      canvases: { count: summary.canvases, detached: summary.detachedCanvases, bytes: canvasBytes },
      workers: await workerCount()
    }
  }

  const tabSelectorFor = (name) => `[data-tab-id$=${JSON.stringify('/' + name)}]`
  const showTab = async (name, wait = 500) => {
    await js(`document.querySelector(${JSON.stringify(tabSelectorFor(name))})?.click()`)
    await sleep(wait)
  }
  const retainedKeys = () =>
    js(
      `[...document.querySelectorAll('[data-retained-preview]')].map((element) => element.querySelector('[data-tab-id], [aria-label]') ? element.dataset.retainedPreview : element.dataset.retainedPreview)`
    )

  // Retained views under memory pressure: byte-budget eviction of static
  // previews, released sources and object URLs, protected CSV draft and save.
  await measure('retained', async () => {
    const images = config.bigImages
    const csv = config.csvDocument
    const before = await liveObjects()

    // CSV: start a draft, then leave the tab. Leaving flushes the draft and
    // schedules the save; neither may be lost to eviction.
    await showTab(csv, 1200)
    await js(
      `(() => { const input = document.querySelector('input[aria-label="Formula or cell value"]'); input.focus(); const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(input, 'Draft value'); input.dispatchEvent(new Event('input', { bubbles: true })); return input.value })()`
    )

    const imageUrls = {}
    for (const name of images) {
      await showTab(name, 900)
      imageUrls[name] = await js(
        `[...document.querySelectorAll('[data-retained-preview]')].find((element) => element.getAttribute('aria-hidden') === 'false')?.querySelector('img')?.src ?? null`
      )
    }
    const during = await liveObjects()
    check(
      during.buffers.bytes > 0,
      'live object probe sees retained source buffers',
      during.buffers
    )
    const shownImages = await js(`document.querySelectorAll('[data-retained-preview] img').length`)
    check(shownImages < images.length, 'byte budget evicts older image views', { shownImages })
    const firstRevoked = await js(
      `fetch(${JSON.stringify(imageUrls[images[0]])}).then(() => false, () => true)`
    )
    check(firstRevoked, 'evicted image object URL is revoked', { url: imageUrls[images[0]] })

    const readsBefore = readsOf(images[0])
    await showTab(images[0], 900)
    check(
      readsOf(images[0]) > readsBefore,
      'evicted preview re-reads its source (cache released)',
      {
        before: readsBefore,
        after: readsOf(images[0])
      }
    )
    const readsCached = readsOf(images.at(-1))
    await showTab(images.at(-1), 600)
    check(readsOf(images.at(-1)) === readsCached, 'retained preview reuses its source', {
      before: readsCached,
      after: readsOf(images.at(-1))
    })

    // Back to the CSV: the draft value survived and reached the file.
    await showTab(csv, 800)
    const cell = await js(
      `document.querySelector('input[aria-label="Formula or cell value"]')?.value ?? null`
    )
    const deadline = Date.now() + 8000
    let onDisk = ''
    while (Date.now() < deadline) {
      onDisk = fs.readFileSync(path.join(config.workspace, csv), 'utf8')
      if (onDisk.includes('Draft value')) break
      await sleep(200)
    }
    check(cell === 'Draft value', 'CSV draft survives preview eviction', { cell })
    check(onDisk.includes('Draft value'), 'CSV save completes after leaving the tab', {})
    // Restore the fixture for later runs.
    fs.writeFileSync(path.join(config.workspace, csv), onDisk.replace('Draft value', 'Name'))

    // Close every preview tab; live buffers and canvases return to the start level.
    for (const name of [...images, csv]) {
      await js(
        `document.querySelector(${JSON.stringify(`${tabSelectorFor(name)} [aria-label="Close tab"]`)})?.click()`
      )
      await sleep(250)
    }
    await sleep(1200)
    const after = await liveObjects()
    check(
      after.canvases.bytes === 0 && after.canvases.detached === 0,
      'no canvas memory after closing previews',
      after.canvases
    )
    check(
      after.buffers.bytes <= before.buffers.bytes + 2 * 1024 * 1024,
      'array buffers return to the starting level',
      {
        before: before.buffers,
        after: after.buffers
      }
    )
    check((await retainedKeys()).length === 0, 'no retained views after closing all previews', {})
    return { before, during, after }
  })

  // A shown preview alone over the byte budget is kept and reported.
  await measure('pdf-budget', async () => {
    await waitFor(`document.querySelector('canvas')?.width > 0`, 'pdf canvas', 30000)
    await sleep(1500)
    const warned = consoleMessages.some((message) =>
      message.includes('exceed the preview memory budget')
    )
    const shown = await js(
      `document.querySelectorAll('[data-retained-preview][aria-hidden="false"] canvas').length`
    )
    check(warned && shown > 0, 'active preview over budget stays shown and is reported', {
      warned,
      shown
    })
    return {}
  })

  // Lazy preview renderers: nothing heavy before first use, then each format
  // loads, revisits, fails, and survives being closed mid-load.
  const HEAVY =
    /PdfPreviewPane|XlsxPreviewPane|DocxPreviewPane|PptxFlatPreviewPane|pdfjs|pdf\.worker|xlsx|docx-preview|jszip/i
  const loadedModules = () =>
    js(
      `[...new Set([...performance.getEntriesByType('resource').map((entry) => entry.name), ...[...document.scripts].map((script) => script.src)])]`
    )
  // Startup cost on a Markdown document: first paragraph time and memory
  // before any preview is used. Works on revisions without the stage 6 split.
  await measure('startup', async () => {
    const objects = await liveObjects()
    const modules = (await loadedModules()).filter((name) => HEAVY.test(name))
    return {
      firstDocumentMs: result.firstDocumentMs,
      heapBeforeUse: objects.heap,
      objectBytes: objects.objectBytes,
      heavyModules: modules.length
    }
  })

  await measure('formats', async () => {
    const initialModules = (await loadedModules()).filter((name) => HEAVY.test(name))
    const pdfjsGlobal = await js(`typeof globalThis.pdfjsLib !== 'undefined'`)
    check(
      initialModules.length === 0 && !pdfjsGlobal,
      'markdown-only start loads no heavy preview renderer',
      {
        initialModules,
        pdfjsGlobal
      }
    )
    const beforeUse = await liveObjects()

    const closeTab = (name) =>
      js(
        `document.querySelector(${JSON.stringify(`${tabSelectorFor(name)} [aria-label="Close tab"]`)})?.click()`
      )
    const waitText = async (selectorOrText, label, timeout = 15000) => {
      const deadline = Date.now() + timeout
      while (Date.now() < deadline) {
        const found = await js(
          `(() => { const shown = [...document.querySelectorAll('[data-retained-preview]')].find((element) => element.getAttribute('aria-hidden') === 'false'); return Boolean(shown && (${JSON.stringify(selectorOrText)}.startsWith('css:') ? shown.querySelector(${JSON.stringify(selectorOrText)}.slice(4)) : shown.textContent.includes(${JSON.stringify(selectorOrText)}))) })()`
        )
        if (found) {
          check(true, label)
          return true
        }
        await sleep(50)
      }
      check(false, label, {})
      return false
    }

    // Close while loading: hold the pptx renderer chunk request, close the tab
    // while it is pending, then let the request finish.
    const paused = []
    const onPaused = (_event, method, params) => {
      if (method === 'Fetch.requestPaused') paused.push(params.requestId)
    }
    dbg.on('message', onPaused)
    await cdp('Fetch.enable', { patterns: [{ urlPattern: '*PptxFlatPreviewPane*' }] })
    await js(
      `document.querySelector(${JSON.stringify(tabSelectorFor(config.formats.pptx))})?.click()`
    )
    const holdDeadline = Date.now() + 10000
    while (paused.length === 0 && Date.now() < holdDeadline) await sleep(20)
    const heldWhileOpen = paused.length > 0
    await closeTab(config.formats.pptx)
    await sleep(200)
    for (const requestId of paused)
      await cdp('Fetch.continueRequest', { requestId }).catch(() => {})
    await cdp('Fetch.disable')
    dbg.off('message', onPaused)
    await sleep(800)
    const errorsAfterClose = consoleMessages.filter((message) =>
      /error|unmounted|failed/i.test(message)
    )
    // file:// module requests (prod) cannot be held through Fetch; the dev run
    // covers the pending-chunk case and prod closes during the source read.
    if (result.environment.rendererUrl === 'dev-server')
      check(heldWhileOpen, 'pptx renderer chunk was pending when the tab closed', {
        paused: paused.length
      })
    check(
      !(await js(
        `document.querySelector(${JSON.stringify(tabSelectorFor(config.formats.pptx))}) !== null`
      )) && (await retainedKeys()).every((key) => !key.includes('pptx')),
      'preview tab closes while its renderer loads',
      {}
    )
    check(errorsAfterClose.length === 0, 'closing during renderer load logs no errors', {
      errorsAfterClose
    })

    const timings = {}
    for (const [kind, name, expected] of [
      ['pdf', config.formats.pdf, 'css:canvas'],
      ['docx', config.formats.docx, 'Docx fixture paragraph 1.'],
      ['csv', config.formats.csv, 'css:[role="grid"]'],
      ['xlsx', config.formats.xlsx, 'Row 1']
    ]) {
      const started = Date.now()
      await showTab(name, 0)
      await waitText(expected, `${kind} first open renders`)
      timings[kind] = Date.now() - started
      if (kind === 'csv') {
        const sheetModules = (await loadedModules()).filter((entry) => /xlsx/i.test(entry))
        check(sheetModules.length === 0, 'csv opens without loading the xlsx renderer', {
          sheetModules
        })
      }
    }
    // pptx opens after its interrupted first load.
    await js(
      `(() => { const node = [...document.querySelectorAll('[data-file-node]')].find((row) => row.textContent.trim().startsWith(${JSON.stringify(config.formats.pptx.replace(/\.[^.]+$/, ''))})); node?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); node?.click(); return Boolean(node) })()`
    )
    await waitText('Slide 1 title', 'pptx opens after an interrupted first load')

    // Revisit: every format shows again without a loading view.
    for (const [kind, name, expected] of [
      ['pdf', config.formats.pdf, 'css:canvas'],
      ['docx', config.formats.docx, 'Docx fixture paragraph 1.'],
      ['xlsx', config.formats.xlsx, 'Row 1']
    ]) {
      await showTab(name, 0)
      await waitText(expected, `${kind} revisit renders`, 3000)
    }

    // Read failure shows the existing error view.
    await showTab(config.formats.broken, 0)
    await waitText('Preview unavailable', 'broken PDF shows the preview error view')
    return { timings, beforeUse, firstDocumentMs: result.firstDocumentMs }
  })

  // Idle observation: app-wide CPU and wakeups, sampled from the main process.
  async function observeIdle(durationMs) {
    const samples = []
    const sampleEvery = Math.min(30000, durationMs)
    app.getAppMetrics() // first call primes the CPU counters
    for (let elapsed = 0; elapsed < durationMs; elapsed += sampleEvery) {
      await sleep(sampleEvery)
      const metrics = app.getAppMetrics()
      samples.push({
        at: elapsed + sampleEvery,
        cpuPercent: Number(
          metrics.reduce((sum, item) => sum + item.cpu.percentCPUUsage, 0).toFixed(2)
        ),
        idleWakeups: metrics.reduce((sum, item) => sum + (item.cpu.idleWakeupsPerSecond ?? 0), 0),
        byType: Object.fromEntries(
          metrics.map((item) => [
            `${item.type}:${item.pid}`,
            Number(item.cpu.percentCPUUsage.toFixed(2))
          ])
        )
      })
    }
    const objects = await liveObjects()
    const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
    return {
      cpuMedian: median(samples.map((sample) => sample.cpuPercent)),
      wakeupsMedian: median(samples.map((sample) => sample.idleWakeups)),
      heap: objects.heap,
      objectBytes: objects.objectBytes,
      canvases: objects.canvases,
      workers: objects.workers,
      samples
    }
  }

  await measure('idle', async () => {
    const afterStart = await observeIdle(config.idleMs)
    for (let index = 0; index < config.roundTrips; index += 1)
      for (const name of config.cycleDocuments) {
        await js(
          `[...document.querySelectorAll('[data-file-node]')].find((node) => node.textContent.trim().startsWith(${JSON.stringify(name.replace(/\.[^.]+$/, ''))}))?.click()`
        )
        await sleep(500)
        await js(
          `document.querySelector(${JSON.stringify(`[data-tab-id$="/${name}"] [aria-label="Close tab"]`)})?.click()`
        )
        await sleep(200)
      }
    const afterPreviews = await observeIdle(config.idleMs)
    return { afterStart, afterPreviews }
  })

  // Open and close a preview tab repeatedly through the tree and tab close button.
  await measure('preview-cycle', async () => {
    const samples = []
    const openAndClose = async (name) => {
      const label = name.replace(/\.[^.]+$/, '')
      await js(
        `[...document.querySelectorAll('[data-file-node]')].find((node) => node.textContent.trim().startsWith(${JSON.stringify(label)}))?.click()`
      )
      await sleep(600)
      await js(
        `document.querySelector(${JSON.stringify(`[data-tab-id$="/${name}"] [aria-label="Close tab"]`)})?.click()`
      )
      await sleep(250)
    }
    // Warm the code paths once so lazy modules and caches are in place.
    for (const name of config.cycleDocuments) await openAndClose(name)
    const start = await liveObjects()
    for (let index = 0; index < config.roundTrips; index += 1) {
      for (const name of config.cycleDocuments) await openAndClose(name)
      if (index % 5 === 4) samples.push({ round: index + 1, ...(await liveObjects()) })
    }
    const end = samples.at(-1) ?? start
    const MiB = 1024 * 1024
    check(end.workers <= start.workers, 'PDF workers do not accumulate', {
      start: start.workers,
      end: end.workers
    })
    check(
      end.canvases.count <= start.canvases.count && end.canvases.bytes === 0,
      'canvases do not accumulate',
      {
        start: start.canvases,
        end: end.canvases
      }
    )
    check(end.buffers.bytes <= start.buffers.bytes + MiB, 'array buffer bytes stay flat', {
      start: start.buffers,
      end: end.buffers
    })
    // JS object memory must stay flat once warm. The V8 used size is reported
    // too; it also counts compiled code, which keeps growing slowly.
    const first = samples[0] ?? start
    check(
      end.objectBytes - first.objectBytes < 256 * 1024,
      'JS object memory is stable across round trips',
      {
        objectBytes: samples.map((sample) => sample.objectBytes),
        heap: samples.map((sample) => sample.heap)
      }
    )
    return { start, samples }
  })
}

app.on('browser-window-created', (_event, win) => {
  if (owned) return
  owned = true
  run(win)
    .catch((error) => {
      invalidate('scenario error')
      result.error = String(error?.stack ?? error)
    })
    .finally(finish)
})

require(config.mainEntry)
