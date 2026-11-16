import assert from 'node:assert/strict'
import test, { beforeEach } from 'node:test'
import { resolve, join } from 'node:path'
import { mkdtemp, writeFile, rm, mkdir, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { loadTs } from './lib/loadTs.mjs'

const disk = new Map()
const reads = []
const stats = []
const diagnostics = []
const baseline = (content, mtimeMs = 1) => ({
  hash: `hash:${content}`,
  mtimeMs,
  size: content.length
})
globalThis.window = {
  api: {
    async readFile(path) {
      reads.push(path)
      const file = disk.get(path)
      return file
        ? {
            success: true,
            kind: 'markdown',
            filePath: path,
            content: file.content,
            baseline: baseline(file.content, file.mtimeMs)
          }
        : { success: false }
    },
    async statBatch(paths) {
      stats.push(paths)
      return paths.map((path) => {
        const file = disk.get(path)
        return file ? baseline(file.content, file.mtimeMs) : null
      })
    },
    recordDiagnostic(record) {
      diagnostics.push(record)
    },
    async customPageIsSelfSave() {
      return false
    }
  }
}
const {
  useTabStore,
  splitFrontmatter,
  createEmptyFrontmatterState,
  syncTabFromDisk,
  checkOpenTabsFromDisk,
  manuallyReloadTab,
  previewDiskStats,
  registerEditBuffer
} = await loadTs('scripts/fixtures/external-sync/entry.ts', {
  alias: {
    '@renderer/features/spreadsheet': resolve('scripts/fixtures/save-pipeline/spreadsheetStub.ts'),
    '@renderer': resolve('src/renderer')
  }
})
function open(path = '/w/a.md', content = 'old') {
  disk.set(path, { content, mtimeMs: 1 })
  useTabStore
    .getState()
    .openTab(path, path.split('/').pop(), '', splitFrontmatter(content, baseline(content)), false)
  return useTabStore.getState().tabs.find((tab) => tab.id === path)
}
const tab = (id = '/w/a.md') => useTabStore.getState().tabs.find((tab) => tab.id === id)
beforeEach(() => {
  useTabStore.getState().closeAllTabs()
  disk.clear()
  reads.length = 0
  stats.length = 0
  diagnostics.length = 0
  window.confirm = () => false
})

test('focus check reloads a clean note and records a watcher miss', async () => {
  open()
  disk.set('/w/a.md', { content: 'external', mtimeMs: 2 })
  await checkOpenTabsFromDisk()
  assert.equal(tab().bodyContent, 'external')
  assert.equal(tab().saveState?.status ?? 'idle', 'idle')
  assert.equal(diagnostics.at(-1).message, '[external-sync] missed-by-watcher')
})
test('dirty note keeps its draft and baseline and flags a conflict', async () => {
  open()
  useTabStore.getState().updateBodyContent('/w/a.md', 'draft')
  disk.set('/w/a.md', { content: 'external', mtimeMs: 2 })
  await checkOpenTabsFromDisk()
  assert.equal(tab().bodyContent, 'draft')
  assert.equal(tab().diskBaseline.hash, 'hash:old')
  assert.equal(tab().saveState.status, 'conflict')
})
test('unchanged mtime and size do not read content', async () => {
  open()
  await checkOpenTabsFromDisk()
  assert.equal(reads.length, 0)
})
test('same bytes with a new mtime update metadata without reloading', async () => {
  const before = open()
  disk.set('/w/a.md', { content: 'old', mtimeMs: 2 })
  await checkOpenTabsFromDisk()
  assert.equal(tab().bodyContent, before.bodyContent)
  assert.equal(tab().previewNonce, before.previewNonce)
  assert.equal(tab().diskBaseline.mtimeMs, 2)
  await checkOpenTabsFromDisk()
  assert.equal(reads.length, 1)
  assert.equal(diagnostics.length, 0)
})
test('watcher reload does not record a missed watcher event', async () => {
  open()
  disk.set('/w/a.md', { content: 'external', mtimeMs: 2 })
  await syncTabFromDisk('/w/a.md', 'watcher')
  assert.equal(tab().bodyContent, 'external')
  assert.equal(diagnostics.length, 0)
})
test('overlapping checks on a path issue one stat and one read', async () => {
  open()
  disk.set('/w/a.md', { content: 'external', mtimeMs: 2 })
  await Promise.all([checkOpenTabsFromDisk(), checkOpenTabsFromDisk()])
  assert.equal(stats.length, 1)
  assert.equal(reads.length, 1)
})
test('activation checks only visible tabs', async () => {
  open('/w/a.md')
  open('/w/b.md')
  disk.set('/w/a.md', { content: 'external', mtimeMs: 2 })
  await checkOpenTabsFromDisk()
  assert.equal(tab('/w/a.md').bodyContent, 'old')
  useTabStore.getState().setActiveTab('/w/a.md')
  await checkOpenTabsFromDisk()
  assert.equal(tab('/w/a.md').bodyContent, 'external')
})
test('preview check invalidates bytes once until its next load', async () => {
  const path = '/w/a.pdf'
  useTabStore.getState().openTab(
    path,
    'a.pdf',
    '',
    {
      viewKind: 'preview',
      previewFormat: 'pdf',
      bodyContent: '',
      frontmatter: createEmptyFrontmatterState(),
      diskFileContent: '',
      diskBaseline: null
    },
    false
  )
  const before = tab(path).previewNonce
  previewDiskStats.set(path, { mtimeMs: 1, size: 3, nonce: before })
  disk.set(path, { content: 'pdf changed', mtimeMs: 2 })
  await checkOpenTabsFromDisk()
  assert.equal(tab(path).previewNonce, before + 1)
  await checkOpenTabsFromDisk()
  assert.equal(tab(path).previewNonce, before + 1)
})
test('manual reload confirms before discarding a dirty draft', async () => {
  open()
  useTabStore.getState().updateBodyContent('/w/a.md', 'draft')
  disk.set('/w/a.md', { content: 'external', mtimeMs: 2 })
  await manuallyReloadTab('/w/a.md')
  assert.equal(tab().bodyContent, 'draft')
  window.confirm = (message) => {
    assert.equal(message, 'Discard your edits and reload the file from disk?')
    return true
  }
  await manuallyReloadTab('/w/a.md')
  assert.equal(tab().bodyContent, 'external')
})
test('pending edit buffers are protected even before the store becomes dirty', async () => {
  const opened = open()
  const dispose = registerEditBuffer(opened.sessionId, {
    hasPending: () => true,
    flush: () => true,
    discard: () => {}
  })
  try {
    disk.set('/w/a.md', { content: 'external', mtimeMs: 2 })
    await checkOpenTabsFromDisk()
    assert.equal(tab().bodyContent, 'old')
    assert.equal(tab().saveState.status, 'conflict')
  } finally {
    dispose()
  }
})

const { SelfWriteTracker } = await loadTs('src/main/fs/selfWriteTracker.ts')
const { workspaceStatBatch } = await loadTs('src/main/fs/workspaceStatBatch.ts')
test('external write within the self-write window is never suppressed', async () => {
  const root = await mkdtemp(join(tmpdir(), 'maek-self-write-'))
  try {
    const path = join(root, 'note.md')
    const tracker = new SelfWriteTracker()
    tracker.mark(path, 1, 'app save')
    await writeFile(path, 'app save')
    assert.equal(await tracker.matches(path, 1), true)
    assert.equal(await tracker.matches(path, 2), false)
    await writeFile(path, 'external')
    assert.equal(await tracker.matches(path, 1), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
test('stat batch preserves order and rejects missing, outside and symlink escapes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'maek-stat-'))
  try {
    const workspace = join(root, 'workspace')
    await mkdir(workspace)
    await writeFile(join(workspace, 'note.md'), 'abc')
    const outside = join(root, 'outside.md')
    await writeFile(outside, 'outside')
    await symlink(outside, join(workspace, 'link.md'))
    const result = await workspaceStatBatch(workspace, [
      join(workspace, 'note.md'),
      join(workspace, 'missing.md'),
      outside,
      join(workspace, 'link.md'),
      workspace
    ])
    assert.equal(result[0].size, 3)
    assert.ok(Number.isInteger(result[0].mtimeMs))
    assert.deepEqual(result.slice(1), [null, null, null, null])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a conflict already reported by the watcher is not logged as a missed event on focus', async () => {
  open()
  useTabStore.getState().updateBodyContent('/w/a.md', 'draft')
  disk.set('/w/a.md', { content: 'external', mtimeMs: 2 })
  await syncTabFromDisk('/w/a.md', 'watcher')
  await checkOpenTabsFromDisk()
  assert.equal(tab().saveState.status, 'conflict')
  assert.equal(diagnostics.length, 0)
})
