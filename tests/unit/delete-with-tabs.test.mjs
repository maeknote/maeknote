// P1 Item 2: deleteWithTabs closes tabs only after the delete succeeds, blocks
// dirty tabs, surfaces TRASH_FAILED for the permanent-delete prompt, and treats
// NOT_FOUND as already deleted.

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'

const { deleteWithTabs } = await loadTs('src/renderer/features/explorer/utils/deleteWithTabs.ts')

function harness({ tabs = [], result, throws = false } = {}) {
  const closed = []
  const deleted = []
  const deps = {
    getTabs: () => tabs,
    closeTabs: (ids) => closed.push(...ids),
    deleteFile: async () => {
      if (throws) throw new Error('ipc down')
      return result
    },
    onDeleted: (path) => deleted.push(path)
  }
  return { deps, closed, deleted }
}

test('closes tabs only after a successful delete', async () => {
  const { deps, closed, deleted } = harness({
    tabs: [{ id: 't1', dirty: false }],
    result: { success: true, undoToken: null }
  })
  const outcome = await deleteWithTabs('/w/a.md', deps)
  assert.deepEqual(outcome, { status: 'deleted' })
  assert.deepEqual(closed, ['t1'])
  assert.deepEqual(deleted, ['/w/a.md'])
})

test('dirty tabs block the delete and never close', async () => {
  const { deps, closed } = harness({
    tabs: [{ id: 't1', dirty: true }],
    result: { success: true, undoToken: null }
  })
  const outcome = await deleteWithTabs('/w/a.md', deps)
  assert.equal(outcome.status, 'blocked-dirty')
  assert.deepEqual(closed, [])
})

test('TRASH_FAILED returns trash-failed without closing tabs', async () => {
  const { deps, closed } = harness({
    tabs: [{ id: 't1', dirty: false }],
    result: { success: false, error: 'locked', code: 'TRASH_FAILED' }
  })
  const outcome = await deleteWithTabs('/w/a.md', deps)
  assert.deepEqual(outcome, { status: 'trash-failed', error: 'locked' })
  assert.deepEqual(closed, [], 'tabs must stay open so the file can be recovered')
})

test('permanent delete passes the option through', async () => {
  const seen = []
  const outcome = await deleteWithTabs(
    '/w/a.md',
    {
      getTabs: () => [],
      closeTabs: () => {},
      deleteFile: async (path, captureUndo, opts) => {
        seen.push(opts)
        return { success: true, undoToken: null }
      }
    },
    { permanent: true }
  )
  assert.equal(outcome.status, 'deleted')
  assert.equal(seen.length, 1)
  assert.equal(seen[0].permanent, true)
})

test('NOT_FOUND counts as deleted and closes tabs', async () => {
  const { deps, closed } = harness({
    tabs: [{ id: 't1', dirty: false }],
    result: { success: false, error: 'gone', code: 'NOT_FOUND' }
  })
  const outcome = await deleteWithTabs('/w/a.md', deps)
  assert.equal(outcome.status, 'not-found')
  assert.deepEqual(closed, ['t1'])
})

test('an IPC throw is reported as error and keeps tabs open', async () => {
  const { deps, closed } = harness({ tabs: [{ id: 't1', dirty: false }], throws: true })
  const outcome = await deleteWithTabs('/w/a.md', deps)
  assert.equal(outcome.status, 'error')
  assert.deepEqual(closed, [])
})
