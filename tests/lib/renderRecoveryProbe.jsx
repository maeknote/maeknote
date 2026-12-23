// Real production components; only the filesystem IPC is replaced by synthetic assets.
/* eslint @typescript-eslint/explicit-function-return-type: "off" */
import { Component, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { EditorPane } from '../../src/renderer/features/editor/components/EditorPane'
import { XlsxPreviewPane } from '../../src/renderer/features/editor/components/preview/XlsxPreviewPane'
import { ToastProvider } from '../../src/renderer/shared/components'
import { ViewErrorBoundary, ViewErrorFallback } from '../../src/renderer/shared/components'
import { useTabStore } from '../../src/renderer/features/editor/stores/tabStore'
import { splitFrontmatter } from '../../src/renderer/features/editor/utils/frontmatter'
import { PropertyValueEditor } from '../../src/renderer/features/editor/components/frontmatter/PropertyValueEditor'
import {
  flushEditBuffers,
  hasPendingEdits
} from '../../src/renderer/features/editor/services/editBuffers'

const rootElement = document.getElementById('root')
const root = createRoot(rootElement)
const wait = (ms = 80) => new Promise((resolve) => setTimeout(resolve, ms))
const until = async (read, message) => {
  const deadline = performance.now() + 5000
  for (;;) {
    const value = read()
    if (value) return value
    if (performance.now() > deadline) throw new Error(message)
    await wait(10)
  }
}
const errors = []
window.addEventListener('error', (event) => {
  errors.push({ message: event.message, stack: event.error?.stack })
  event.preventDefault()
})
window.addEventListener('unhandledrejection', (event) => {
  errors.push({ rejection: String(event.reason) })
  event.preventDefault()
})

const blobs = new Map()
const originalCreate = URL.createObjectURL.bind(URL)
const originalRevoke = URL.revokeObjectURL.bind(URL)
URL.createObjectURL = (blob) => {
  const url = originalCreate(blob)
  blobs.set(url, blob.size)
  return url
}
URL.revokeObjectURL = (url) => {
  blobs.delete(url)
  originalRevoke(url)
}
let reads = 0
let assetRevision = 0
let readDelay = 0
window.api = {
  ...window.probeApi,
  onFileContentChanged: () => () => {},
  onFileChanges: () => () => {},
  setPinchZoomEnabled: async () => {},
  readPreviewSource: async (filePath) => {
    reads++
    if (readDelay) await wait(readDelay)
    const text = `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1" fill="${assetRevision ? 'blue' : 'red'}" /></svg>`
    return {
      success: true,
      filePath,
      mime: 'image/svg+xml',
      bytes: new TextEncoder().encode(text.padEnd(512 * 1024, ' ')).buffer
    }
  }
}

function StoreNote() {
  const tab = useTabStore((state) =>
    state.tabs.find((candidate) => candidate.id === state.activeTabId)
  )
  if (!tab) return null
  const name = tab.id
  return (
    <EditorPane
      key={name}
      tabId={name}
      initialContent={tab.bodyContent}
      onUpdate={(body) => useTabStore.getState().updateBodyContent(name, body)}
    />
  )
}
const renderNote = (name, content) => {
  useTabStore
    .getState()
    .openTab(name, name.split('/').pop(), 'fixture', splitFrontmatter(content), false)
  flushSync(() =>
    root.render(
      <ToastProvider>
        <aside>Sidebar sentinel</aside>
        <StoreNote key={name} />
      </ToastProvider>
    )
  )
}
const close = () => {
  flushSync(() => root.render(<aside>Sidebar sentinel</aside>))
  useTabStore.getState().closeAllTabs({ preserveInHistory: false })
}
const blobSnapshot = () => ({
  urls: blobs.size,
  bytes: [...blobs.values()].reduce((a, b) => a + b, 0)
})
const report = (value) => window.probeApi.progress(value)

async function images() {
  const batches = []
  for (let batch = 0; batch < 3; batch++) {
    for (let item = 0; item < 8; item++) {
      const index = batch * 8 + item
      renderNote(`/fixture/note-${index}.md`, `![image](/fixture/image-${index}.svg)`)
      await wait()
      const image = rootElement.querySelector('img')
      if (!image) throw new Error('Expected a mounted image')
      await image.decode()
      close()
      await wait(10)
    }
    const snapshot = blobSnapshot()
    batches.push(snapshot)
    await report({ stage: 'images closed', batch, ...snapshot })
  }
  const url = [...blobs.keys()][0]
  const beforeReads = reads
  assetRevision = 1
  renderNote('/fixture/changed.md', '![image](/fixture/image-0.svg)')
  await wait()
  const image = rootElement.querySelector('img')
  await image.decode()
  const stale = {
    sameUrl: image.src === url,
    rereads: reads - beforeReads,
    body: (await (await fetch(image.src)).text()).trim()
  }
  close()
  readDelay = 200
  renderNote('/fixture/abandoned.md', '![image](/fixture/abandoned.svg)')
  await wait(10)
  close()
  await wait(300)
  const abandoned = blobSnapshot()
  return {
    batches,
    stale,
    abandoned,
    mountedImages: rootElement.querySelectorAll('img').length,
    errors
  }
}

async function failure(kind) {
  const before = rootElement.childElementCount
  function Broken() {
    useEffect(() => {
      if (kind === 'effect') throw new Error('Injected commit-effect failure')
    }, [])
    if (kind === 'render') throw new Error('Injected render failure')
    return <span>Content</span>
  }
  flushSync(() =>
    root.render(
      <>
        <aside>Sidebar sentinel</aside>
        <Broken />
      </>
    )
  )
  await wait()
  return {
    before,
    after: rootElement.childElementCount,
    sidebar: rootElement.textContent.includes('Sidebar sentinel'),
    errors
  }
}

async function boundaryDraft(isolated = false) {
  let committed = 7
  let shouldThrow = false
  const caught = []
  const sessionId = 'probe-pending-property'
  let ownerUnmounts = 0
  function Owner() {
    useEffect(
      () => () => {
        ownerUnmounts++
      },
      []
    )
    return (
      <>
        <PropertyValueEditor
          value={committed}
          valueType="number"
          sessionId={sessionId}
          onChange={(value) => {
            committed = value
          }}
        />
        <ViewErrorBoundary
          resetKey="probe-view"
          viewLabel="probe"
          fallback={({ retry }) => <ViewErrorFallback retry={retry} />}
        >
          <BrokenSibling />
        </ViewErrorBoundary>
      </>
    )
  }
  function BrokenSibling() {
    if (shouldThrow) throw new Error('Injected sibling failure')
    return null
  }
  class ProbeBoundary extends Component {
    state = { failed: false }
    static getDerivedStateFromError() {
      return { failed: true }
    }
    componentDidCatch(error) {
      caught.push(error.message)
    }
    render() {
      if (this.state.failed) return <p role="alert">Document failed</p>
      return (
        <>
          <PropertyValueEditor
            value={committed}
            valueType="number"
            sessionId={sessionId}
            onChange={(value) => {
              committed = value
            }}
          />
          <BrokenSibling />
        </>
      )
    }
  }
  const render = () =>
    flushSync(() =>
      root.render(
        <>
          <aside>Sidebar sentinel</aside>
          {isolated ? <Owner /> : <ProbeBoundary />}
        </>
      )
    )
  render()
  await wait()
  const input = rootElement.querySelector('input')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '72')
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await wait()
  const before = { committed, input: input.value, pending: hasPendingEdits(sessionId) }
  if (!before.pending || before.committed !== 7 || before.input !== '72')
    throw new Error('Pending input setup failed')
  shouldThrow = true
  render()
  await wait()
  if (isolated) {
    if (
      !hasPendingEdits(sessionId) ||
      rootElement.querySelector('input')?.value !== '72' ||
      ownerUnmounts !== 0
    )
      throw new Error('Local boundary lost owner or pending input')
    shouldThrow = false
    rootElement.querySelector('button').click()
    await wait()
    if (rootElement.querySelector('[role="alert"]')) throw new Error('Explicit retry failed')
    await flushEditBuffers(sessionId)
    if (committed !== 72 || ownerUnmounts !== 0)
      throw new Error('Recovered view failed to preserve pending draft')
    return { before, after: { committed, ownerUnmounts, recovered: true }, errors }
  }
  await flushEditBuffers(sessionId)
  const after = {
    committed,
    pending: hasPendingEdits(sessionId),
    fallback: Boolean(rootElement.querySelector('[role="alert"]')),
    sidebar: rootElement.textContent.includes('Sidebar sentinel')
  }
  if (!after.fallback || !after.sidebar || after.committed !== 7 || after.pending)
    throw new Error('Expected boundary unmount to lose the uncommitted input on current code')
  return { before, after, caught, errors }
}

window.runProbe = async (config) => {
  close()
  if (config.scenario === 'boundary-draft') return boundaryDraft()
  if (config.scenario === 'boundary-isolation') return boundaryDraft(true)
  if (config.scenario === 'images') return images()
  if (config.scenario.startsWith('fault-')) return failure(config.scenario.slice(6))
  let maxHeartbeatGapMs = 0
  let previous = performance.now()
  const timer = setInterval(() => {
    const now = performance.now()
    maxHeartbeatGapMs = Math.max(maxHeartbeatGapMs, now - previous)
    previous = now
  }, 20)
  await wait()
  const content = config.scenario.startsWith('xlsx') ? null : await window.probeApi.fixture()
  await report({ stage: 'fixture ready', bytes: content?.byteLength ?? 0 })
  let result
  let start = performance.now()
  if (config.scenario.startsWith('markdown')) {
    renderNote('/fixture/document.md', new TextDecoder().decode(content))
    await wait()
    const editor = rootElement.querySelector('.ProseMirror')
    result = {
      editor: Boolean(editor),
      blocks: editor?.children.length ?? 0,
      textLength: editor?.textContent.length ?? 0
    }
    if (config.scenario === 'markdown-edit' || config.scenario === 'markdown-reload') {
      await report({ stage: 'initial document ready', ...result })
      await wait()
      maxHeartbeatGapMs = 0
      previous = performance.now()
      start = performance.now()
      if (config.scenario === 'markdown-reload') {
        useTabStore
          .getState()
          .reloadContent(
            '/fixture/document.md',
            splitFrontmatter(new TextDecoder().decode(content).replace('paragraph', 'changed'))
          )
      } else {
        editor.focus()
        const selection = window.getSelection()
        selection.selectAllChildren(editor)
        selection.collapseToEnd()
        document.execCommand('insertText', false, 'x')
      }
      await wait()
      const stored = useTabStore.getState().tabs[0].bodyContent
      result.storedContentChanged =
        config.scenario === 'markdown-edit'
          ? stored.endsWith('x')
          : stored.startsWith('changed text')
    }
  } else if (config.scenario === 'xlsx-parse') {
    const parsed = await window.api.readXlsxPreview({
      requestId: crypto.randomUUID(),
      tabSessionId: 'probe-xlsx',
      filePath: '/fixture/document.xlsx'
    })
    if (!parsed.success) throw new Error(parsed.error)
    result = {
      sheets: parsed.sheetNames.length,
      cells: parsed.grid ? parsed.grid.rowCount * parsed.grid.colCount : 0,
      reportedBytes: parsed.estimatedBytes
    }
  } else {
    let reportedBytes = null
    flushSync(() =>
      root.render(
        <>
          <aside>Sidebar sentinel</aside>
          <XlsxPreviewPane
            tab={{
              id: '/fixture/document.xlsx',
              sessionId: 'probe-xlsx',
              previewNonce: 0,
              name: 'document.xlsx'
            }}
            onResources={(resources) => {
              reportedBytes = resources.renderBytes
            }}
          />
        </>
      )
    )
    const deadline = performance.now() + 20_000
    while (
      rootElement.textContent.includes('Preparing spreadsheet') &&
      performance.now() < deadline
    )
      await wait(50)
    rootElement.getBoundingClientRect()
    await wait()
    result = {
      cells: rootElement.querySelectorAll('[role="gridcell"]').length,
      reportedBytes,
      errorView: rootElement.textContent.slice(0, 180)
    }
    if (config.scenario === 'xlsx-interaction') {
      const grid = () => rootElement.querySelector('[role="grid"]')
      if (!grid()) throw new Error('Spreadsheet did not mount')
      const key = async (value, extra = {}) => {
        grid().dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, ...extra }))
        await wait(20)
      }
      for (let i = 0; i < 10; i++) await key('PageDown')
      for (let i = 0; i < 20; i++) await key('ArrowRight')
      const selected = () => rootElement.querySelector('[role="gridcell"][aria-selected="true"]')
      const target = await until(() => {
        const cell = selected()
        return Number(cell?.dataset.xlsxRow) >= 100 && Number(cell.dataset.xlsxCol) === 20 && cell
      }, 'Offscreen keyboard navigation failed')
      const savedRow = target.dataset.xlsxRow
      let copied = ''
      navigator.clipboard.writeText = async (value) => {
        copied = value
      }
      await key('c', { ctrlKey: true })
      await until(
        () => copied === String(Number(savedRow) + 21),
        'Copy lost absolute cell coordinates'
      )
      await key('ArrowDown', { shiftKey: true })
      await key('c', { ctrlKey: true })
      await until(() => copied.split('\n').length === 2, 'Shift selection copy failed')
      // Looks at the sheet the moment it is drawn, so a frame with the old selection is noticed.
      const chooseSheet = async (name) => {
        const shown = () => grid()?.getAttribute('aria-label') === `${name} sheet`
        await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('Sheet switch failed')), 15000)
          const observer = new MutationObserver(() => {
            if (!shown()) return
            clearTimeout(timeout)
            observer.disconnect()
            resolve()
          })
          observer.observe(rootElement, { attributes: true, childList: true, subtree: true })
          ;[...rootElement.querySelectorAll('[role="tab"]')]
            .find((tab) => tab.textContent === name)
            .click()
        })
        return Number(selected()?.dataset.xlsxRow)
      }
      const rows = [await chooseSheet('Sheet2'), await chooseSheet('Sheet1')]
      if (rows[0] !== 0 || !(rows[1] >= 100))
        throw new Error(`Sheet selection/scroll was not restored: ${rows}`)
      result.interaction = {
        offscreenNavigation: true,
        coordinateCopy: true,
        shiftRange: true,
        sheetRestoration: true
      }
    }
  }
  const settledMs = performance.now() - start
  await wait()
  clearInterval(timer)
  return {
    ...result,
    settledMs,
    maxHeartbeatGapMs,
    elements: rootElement.querySelectorAll('*').length,
    rootChildren: rootElement.childElementCount,
    errors
  }
}
