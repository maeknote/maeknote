// Renderer save pipeline (R01/W10/R02/E03): serialization, input during a
// save, conflicts pausing autosave, edit-buffer flush, rename lock and close.
// window.api is a fake disk whose writes can be held open.

import assert from 'node:assert/strict'
import test, { beforeEach } from 'node:test'
import { resolve } from 'node:path'
import { loadTs } from './lib/loadTs.mjs'

// --- fake disk -----------------------------------------------------------------

const disk = new Map()
const writes = []
let holdWrites = false
let failNext = null
const held = []

const baselineOf = (content) => ({ hash: `h:${content}`, mtimeMs: 0, size: content.length })

function performWrite({ filePath, content, base, force }) {
  const current = disk.get(filePath)
  if (base && !force) {
    if (current === undefined) return { success: false, code: 'CONFLICT_DELETED', error: 'deleted' }
    if (baselineOf(current).hash !== base.hash) {
      return { success: false, code: 'CONFLICT_CHANGED', error: 'changed' }
    }
  }
  disk.set(filePath, content)
  return { success: true, baseline: baselineOf(content) }
}

globalThis.window = {
  api: {
    async writeFile(filePath, content, options = {}) {
      const request = { filePath, content, ...options }
      writes.push(request)
      if (failNext) {
        const failure = failNext
        failNext = null
        return failure
      }
      if (!holdWrites) return performWrite(request)
      return new Promise((resolveWrite) => held.push(() => resolveWrite(performWrite(request))))
    },
    async readFile(filePath) {
      const content = disk.get(filePath)
      if (content === undefined) return { success: false, error: 'File not found' }
      return {
        success: true,
        kind: 'markdown',
        filePath,
        content,
        size: content.length,
        mime: 'text/markdown',
        isBinary: false,
        baseline: baselineOf(content)
      }
    },
    async moveFile(from, to) {
      disk.set(to, disk.get(from))
      disk.delete(from)
      return { success: true }
    }
  }
}

const api = await loadTs('scripts/fixtures/save-pipeline/entry.ts', {
  alias: {
    '@shared': resolve('src/shared'),
    '@renderer/features/spreadsheet': resolve('scripts/fixtures/save-pipeline/spreadsheetStub.ts'),
    '@renderer': resolve('src/renderer')
  }
})
const {
  useTabStore,
  saveTabSession,
  runAfterSave,
  runPathChangeAfterSave,
  saveAllTabs,
  csvStub,
  closeTabAfterSave,
  registerEditBuffer,
  splitFrontmatter,
  isTabDirty
} = api

const tick = () => new Promise((r) => setTimeout(r, 0))
async function releaseHeld() {
  while (held.length) {
    held.shift()()
    await tick()
  }
}

function open(path, content) {
  disk.set(path, content)
  useTabStore
    .getState()
    .openTab(
      path,
      path.split('/').pop(),
      'w',
      splitFrontmatter(content, baselineOf(content)),
      false
    )
  return useTabStore.getState().tabs.find((t) => t.id === path)
}
const tab = (sessionId) => useTabStore.getState().tabs.find((t) => t.sessionId === sessionId)
const type = (sessionId, body) => useTabStore.getState().updateBodyContent(tab(sessionId).id, body)

beforeEach(() => {
  window.confirm = () => {
    throw new Error('Unexpected discard confirmation')
  }
  useTabStore.getState().closeAllTabs()
  disk.clear()
  writes.length = 0
  held.length = 0
  holdWrites = false
  failNext = null
  csvStub.flushResult = true
  csvStub.flushed.length = 0
})

test('input typed during a save stays dirty and is saved right after', async () => {
  const { sessionId } = open('/w/a.md', 'v0')
  type(sessionId, 'v1')
  holdWrites = true
  const saving = saveTabSession(sessionId)
  await tick()
  type(sessionId, 'v2') // typed while v1 is being written
  await releaseHeld()
  assert.equal(await saving, 'saved')
  assert.deepEqual(
    writes.map((w) => w.content),
    ['v1', 'v2']
  )
  assert.equal(disk.get('/w/a.md'), 'v2')
  assert.equal(isTabDirty(tab(sessionId)), false)
  // The second write was checked against the first write's result.
  assert.equal(writes[1].base.hash, baselineOf('v1').hash)
})

test('overlapping save requests never run two writes of one note at once', async () => {
  const { sessionId } = open('/w/a.md', 'v0')
  type(sessionId, 'v1')
  holdWrites = true
  const first = saveTabSession(sessionId)
  const second = saveTabSession(sessionId)
  await tick()
  assert.equal(held.length, 1)
  await releaseHeld()
  assert.deepEqual(await Promise.all([first, second]), ['saved', 'clean'])
  assert.equal(writes.length, 1)
})

test('an external change pauses saving until the user decides', async () => {
  const { sessionId } = open('/w/a.md', 'v0')
  disk.set('/w/a.md', 'edited elsewhere')
  type(sessionId, 'mine')
  assert.equal(await saveTabSession(sessionId), 'conflict')
  assert.equal(tab(sessionId).saveState.status, 'conflict')
  assert.equal(tab(sessionId).saveState.conflict, 'changed')
  assert.equal(disk.get('/w/a.md'), 'edited elsewhere')

  // More typing + autosave/Cmd+S do not touch the disk while in conflict.
  type(sessionId, 'mine 2')
  assert.equal(await saveTabSession(sessionId), 'conflict')
  assert.equal(writes.length, 1)
  assert.equal(tab(sessionId).bodyContent, 'mine 2')

  // "Overwrite"
  assert.equal(await saveTabSession(sessionId, { force: true }), 'saved')
  assert.equal(disk.get('/w/a.md'), 'mine 2')
  assert.equal(tab(sessionId).saveState, undefined)
})

test('a deleted file is reported, not recreated', async () => {
  const { sessionId } = open('/w/a.md', 'v0')
  disk.delete('/w/a.md')
  type(sessionId, 'mine')
  assert.equal(await saveTabSession(sessionId), 'conflict')
  assert.equal(tab(sessionId).saveState.conflict, 'deleted')
  assert.equal(disk.has('/w/a.md'), false)
})

test('a write error keeps the draft dirty and the next save retries', async () => {
  const { sessionId } = open('/w/a.md', 'v0')
  type(sessionId, 'mine')
  failNext = { success: false, code: 'PERMISSION', error: 'No permission' }
  assert.equal(await saveTabSession(sessionId), 'error')
  assert.equal(tab(sessionId).saveState.status, 'error')
  assert.equal(isTabDirty(tab(sessionId)), true)
  assert.equal(await saveTabSession(sessionId), 'saved')
  assert.equal(disk.get('/w/a.md'), 'mine')
})

test('pending input (e.g. a number not yet blurred) is flushed before the save', async () => {
  const content = '---\ncount: 1\n---\nBody'
  const { sessionId } = open('/w/a.md', content)
  let draft = '7'
  const unregister = registerEditBuffer(sessionId, {
    hasPending: () => draft !== null,
    flush: () => {
      useTabStore.getState().updateFrontmatterRaw(tab(sessionId).id, `count: ${draft}`)
      draft = null
    },
    discard: () => {
      draft = null
    }
  })
  assert.equal(await saveTabSession(sessionId), 'saved')
  assert.equal(disk.get('/w/a.md'), '---\ncount: 7\n---\nBody')
  unregister()
})

test('rename: saves first, and a save requested mid-move lands on the new path', async () => {
  const { sessionId } = open('/w/a.md', 'v0')
  type(sessionId, 'before rename')
  let finishMove
  const renaming = runAfterSave(sessionId, async () => {
    await new Promise((r) => (finishMove = r))
    await window.api.moveFile('/w/a.md', '/w/b.md')
    useTabStore.getState().rebasePaths('/w/a.md', '/w/b.md')
  })
  await tick()
  await tick()
  assert.equal(disk.get('/w/a.md'), 'before rename')
  type(sessionId, 'after rename')
  const saving = saveTabSession(sessionId)
  await tick()
  assert.equal(writes.length, 1, 'the save waits for the move')
  finishMove()
  assert.equal((await renaming).ok, true)
  assert.equal(await saving, 'saved')
  assert.equal(disk.get('/w/b.md'), 'after rename')
  assert.equal(disk.has('/w/a.md'), false)
  assert.equal(tab(sessionId).id, '/w/b.md')
})

test('rename does not run when the save fails', async () => {
  const { sessionId } = open('/w/a.md', 'v0')
  disk.set('/w/a.md', 'edited elsewhere')
  type(sessionId, 'mine')
  let moved = false
  const result = await runAfterSave(sessionId, async () => {
    moved = true
  })
  assert.deepEqual(result, { ok: false, outcome: 'conflict' })
  assert.equal(moved, false)
})

test('a path change and save-all also flush CSV drafts, and stop when that fails', async () => {
  const { sessionId } = open('/w/dir/a.md', 'v0')
  type(sessionId, 'note edit')
  let moved = false
  const moving = await runPathChangeAfterSave('/w/dir', async () => {
    moved = true
  })
  assert.equal(moving.ok, true)
  assert.equal(moved, true)
  assert.deepEqual(csvStub.flushed, ['/w/dir'])
  assert.equal(disk.get('/w/dir/a.md'), 'note edit')

  csvStub.flushResult = false
  moved = false
  const blocked = await runPathChangeAfterSave('/w/dir', async () => {
    moved = true
  })
  assert.deepEqual(blocked, { ok: false, outcome: 'error' })
  assert.equal(moved, false)
  assert.equal(await saveAllTabs(), false)
})

test('close waits for the save; a failed save keeps the tab and its draft', async () => {
  const a = open('/w/a.md', 'v0')
  type(a.sessionId, 'saved on close')
  assert.equal(await closeTabAfterSave('/w/a.md'), true)
  assert.equal(disk.get('/w/a.md'), 'saved on close')
  assert.equal(tab(a.sessionId), undefined)

  const b = open('/w/b.md', 'v0')
  disk.set('/w/b.md', 'edited elsewhere')
  type(b.sessionId, 'draft')
  assert.equal(await closeTabAfterSave('/w/b.md'), false)
  assert.equal(tab(b.sessionId).bodyContent, 'draft')
})

test('an editor remount does not turn unsaved edits into the saved baseline', () => {
  const { sessionId, id } = open('/w/a.md', 'v0')
  type(sessionId, 'unsaved')
  useTabStore.getState().rebaseSaved(id, 'unsaved')
  assert.equal(isTabDirty(tab(sessionId)), true)
})

test('a deleted clean tab closes without confirmation or recreating the file', async () => {
  const { sessionId } = open('/w/deleted.md', 'original')
  disk.delete('/w/deleted.md')
  useTabStore.getState().setTabSaveState(sessionId, {
    status: 'conflict',
    conflict: 'deleted',
    message: 'File deleted'
  })

  assert.equal(await closeTabAfterSave('/w/deleted.md'), true)
  assert.equal(tab(sessionId), undefined)
  assert.equal(writes.length, 0)
  assert.equal(disk.has('/w/deleted.md'), false)
})

test('closing a deleted tab flushes pending edits and respects discard cancellation', async () => {
  const { sessionId } = open('/w/deleted.md', 'original')
  disk.delete('/w/deleted.md')
  let pending = true
  const unregister = registerEditBuffer(sessionId, {
    hasPending: () => pending,
    flush: () => {
      type(sessionId, 'pending edit')
      pending = false
    },
    discard: () => {
      pending = false
    }
  })
  let confirmations = 0
  window.confirm = () => {
    confirmations++
    return false
  }
  try {
    assert.equal(await closeTabAfterSave('/w/deleted.md'), false)
    assert.equal(confirmations, 1)
    assert.equal(tab(sessionId).bodyContent, 'pending edit')
    assert.equal(isTabDirty(tab(sessionId)), true)

    window.confirm = () => true
    assert.equal(await closeTabAfterSave('/w/deleted.md'), true)
    assert.equal(tab(sessionId), undefined)
    assert.equal(disk.has('/w/deleted.md'), false)
    useTabStore.getState().reopenLastClosedTab()
    assert.equal(
      useTabStore.getState().tabs.find((t) => t.id === '/w/deleted.md').bodyContent,
      'pending edit'
    )
  } finally {
    unregister()
  }
})

test('a tab reopened after closing with unsaved edits is still dirty', () => {
  const { sessionId, id } = open('/w/a.md', 'v0')
  type(sessionId, 'unsaved')
  useTabStore.getState().closeTab(id)
  useTabStore.getState().reopenLastClosedTab()
  const reopened = useTabStore.getState().tabs.find((t) => t.id === id)
  assert.equal(reopened.bodyContent, 'unsaved')
  assert.equal(isTabDirty(reopened), true)
})
