import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'
const { useWorkspaceStore } = await loadTs(
  'src/renderer/features/explorer/stores/workspaceStore.ts'
)
const file = (id) => ({ id, name: id.split('/').at(-1), parent: null, isDir: false })
const workspace = () => ({ rootPath: '/w', rootName: 'w', files: [file('/w/a.md')] })

test('switching away from a missing root resets health and abandons deferred changes', () => {
  const store = useWorkspaceStore
  store.getState().setWorkspace(workspace())
  store.getState().setTreeEditing(true)
  store.getState().applyFileChanges({
    rootPath: '/w',
    seq: 1,
    sessionId: 'old',
    changes: [{ op: 'delete', path: '/w/a.md', isDir: false }]
  })
  store.getState().setRootStatus('missing')
  store.getState().setWorkspace(workspace())
  assert.equal(store.getState().rootStatus, 'ok')
  assert.equal(store.getState().treeEditing, false)
  store.getState().setTreeEditing(false)
  assert.deepEqual(
    store.getState().rawFiles.map((f) => f.id),
    ['/w/a.md']
  )
  store.getState().clearWorkspace()
})

test('coalesced frame batches validate each seq before applying their net effect', () => {
  const store = useWorkspaceStore
  store.getState().setWorkspace(workspace())
  store.getState().applyFileChangeBatches([
    {
      rootPath: '/w',
      sessionId: 's',
      seq: 1,
      origin: 'watcher',
      changes: [{ op: 'add', node: file('/w/b.md'), isDir: false }]
    },
    {
      rootPath: '/w',
      sessionId: 's',
      seq: 2,
      origin: 'operation',
      changes: [{ op: 'delete', path: '/w/a.md', isDir: false }]
    },
    {
      rootPath: '/w',
      sessionId: 's',
      seq: 1,
      origin: 'watcher',
      changes: [{ op: 'add', node: file('/w/stale.md'), isDir: false }]
    }
  ])
  assert.deepEqual(
    store.getState().rawFiles.map((f) => f.id),
    ['/w/b.md']
  )
  assert.equal(store.getState().lastChangeSeq, 2)
  store.getState().clearWorkspace()
})

test('a full snapshot cannot overwrite an operation that arrived while the scan was running', async () => {
  const previousWindow = globalThis.window
  let resolveScan
  const store = useWorkspaceStore
  store.getState().setWorkspace(workspace())
  globalThis.window = {
    api: {
      rescanWorkspace: () =>
        new Promise((resolve) => {
          resolveScan = resolve
        })
    }
  }
  try {
    const pending = store.getState().rescanWorkspace()
    store.getState().applyFileChanges({
      rootPath: '/w',
      sessionId: 's',
      seq: 1,
      origin: 'operation',
      changes: [{ op: 'add', node: file('/w/new.md'), isDir: false }]
    })
    resolveScan({ success: true, data: workspace() })
    await pending
    assert.deepEqual(
      store.getState().rawFiles.map((f) => f.id),
      ['/w/a.md', '/w/new.md']
    )
  } finally {
    store.getState().clearWorkspace()
    globalThis.window = previousWindow
  }
})
