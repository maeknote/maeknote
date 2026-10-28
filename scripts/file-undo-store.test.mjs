import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const vanilla = resolve('node_modules/zustand/esm/vanilla.mjs')
const result = await build({
  stdin: {
    contents: `export { useFileUndoStore } from './src/renderer/features/explorer/stores/fileUndoStore.ts'; export { useWorkspaceStore } from 'workspaceStore'`,
    resolveDir: process.cwd()
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  plugins: [
    {
      name: 'isolated-workspace',
      setup(build) {
        build.onResolve({ filter: /^zustand$/ }, () => ({ path: 'zustand', namespace: 'fixture' }))
        build.onResolve({ filter: /workspaceStore$/ }, () => ({
          path: 'workspace',
          namespace: 'fixture'
        }))
        build.onResolve({ filter: /vanilla.mjs$/ }, (args) => ({
          path: pathToFileURL(args.path).href,
          external: true
        }))
        build.onLoad({ filter: /.*/, namespace: 'fixture' }, (args) => ({
          contents:
            args.path === 'zustand'
              ? `export { createStore as create } from ${JSON.stringify(vanilla)}`
              : `import { createStore } from ${JSON.stringify(vanilla)}; export const useWorkspaceStore = createStore(()=>({rootPath:'/w',pendingEditNodeId:null}))`,
          loader: 'js'
        }))
      }
    }
  ]
})
const { useFileUndoStore: store, useWorkspaceStore: workspace } = await import(
  `data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`
)
const discarded = []
globalThis.window = {
  api: {
    discardSnapshots: async (tokens) => discarded.push(...tokens),
    validateFileUndo: async () => ({
      paths: {
        '/w/a': { exists: false, occupied: false, fingerprint: null },
        '/w/b': { exists: true, occupied: true, fingerprint: null }
      },
      tokens: {}
    })
  }
}
globalThis.document = { querySelector: () => null }
const move = { kind: 'move', from: '/w/a', to: '/w/b' }
const notify = () => {}
test.beforeEach(() => {
  store.getState().clear()
  workspace.setState({ rootPath: '/w' })
  discarded.length = 0
})
test('new operations clear redo; undo/redo invert actual applied steps', async () => {
  store.getState().record('Rename', [move])
  await store.getState().run('undo', async (action) => action, notify)
  assert.equal(store.getState().undoStack.length, 0)
  assert.deepEqual(store.getState().redoStack[0].steps, [{ ...move, from: '/w/b', to: '/w/a' }])
  store.getState().record('New move', [move])
  assert.equal(store.getState().redoStack.length, 0)
})
test('single-flight prevents concurrent history execution', async () => {
  store.getState().record('Rename', [move])
  let finish,
    calls = 0
  const run = store.getState().run(
    'undo',
    async (action) => {
      calls++
      await new Promise((resolve) => {
        finish = resolve
      })
      return action
    },
    notify
  )
  await new Promise((resolve) => setTimeout(resolve, 0))
  await store.getState().run(
    'undo',
    async () => {
      throw new Error('second executor ran')
    },
    notify
  )
  assert.equal(calls, 1)
  finish()
  await run
  assert.equal(store.getState().busy, false)
})
test('stack eviction and workspace changes release snapshots', () => {
  for (let i = 0; i < 51; i++)
    store.getState().record('Delete', [{ kind: 'delete', path: `/w/${i}`, snapshotToken: `t${i}` }])
  assert.equal(store.getState().undoStack.length, 50)
  assert.ok(discarded.includes('t0'))
  workspace.setState({ rootPath: '/other' })
  assert.equal(store.getState().undoStack.length, 0)
  assert.equal(discarded.length, 51)
})
test('creation and inline rename are one history entry', () => {
  store
    .getState()
    .record('Create', [{ kind: 'create', path: '/w/a', isDir: false, fingerprint: 'empty' }])
  store.getState().record('Rename b', [move])
  assert.equal(store.getState().undoStack.length, 1)
  assert.equal(store.getState().undoStack[0].steps[0].path, '/w/b')
})
test('mid-group failure rolls back successful steps and drops the failed entry', async () => {
  window.api.validateFileUndo = async () => ({
    paths: Object.fromEntries(
      ['/w/a', '/w/b', '/w/c', '/w/d'].map((path) => [
        path,
        {
          exists: path === '/w/b' || path === '/w/d',
          occupied: path === '/w/b' || path === '/w/d',
          fingerprint: null
        }
      ])
    ),
    tokens: {}
  })
  store.getState().record('Move two', [move, { kind: 'move', from: '/w/c', to: '/w/d' }])
  const executed = []
  await store.getState().run(
    'undo',
    async (action) => {
      executed.push(action)
      if (executed.length === 2) throw new Error('injected failure')
      return action
    },
    notify
  )
  assert.equal(executed.length, 3)
  assert.deepEqual(executed[2], { kind: 'move', from: '/w/c', to: '/w/d' })
  assert.equal(store.getState().undoStack.length, 0)
  assert.equal(store.getState().redoStack.length, 0)
})

test('delete undo/redo captures fresh snapshots and releases consumed tokens', async () => {
  const disk = new Set()
  const snapshots = new Set(['original'])
  let next = 0
  window.api.discardSnapshots = async (tokens) => {
    for (const token of tokens) snapshots.delete(token)
  }
  window.api.validateFileUndo = async (paths, tokens) => ({
    paths: Object.fromEntries(
      paths.map((path) => [
        path,
        { exists: disk.has(path), occupied: disk.has(path), fingerprint: null }
      ])
    ),
    tokens: Object.fromEntries(tokens.map((token) => [token, snapshots.has(token)]))
  })
  const execute = async (action) => {
    if (action.kind === 'restore') {
      assert.ok(snapshots.has(action.token))
      disk.add(action.path)
      return { kind: 'restored', path: action.path }
    }
    assert.equal(action.kind, 'trash')
    disk.delete(action.path)
    const token = `fresh-${++next}`
    snapshots.add(token)
    return { kind: 'delete', path: action.path, snapshotToken: token }
  }
  store.getState().record('Delete', [{ kind: 'delete', path: '/w/a', snapshotToken: 'original' }])
  await store.getState().run('undo', execute, notify)
  assert.ok(disk.has('/w/a'))
  assert.equal(snapshots.size, 0)
  await store.getState().run('redo', execute, notify)
  assert.equal(disk.size, 0)
  assert.ok(snapshots.has('fresh-1'))
  await store.getState().run('undo', execute, notify)
  assert.ok(disk.has('/w/a'))
  assert.equal(snapshots.size, 0)
})
test('copy undo drops redo and releases rollback snapshots', async () => {
  window.api.validateFileUndo = async () => ({
    paths: { '/w/a': { exists: true, occupied: true, fingerprint: null } },
    tokens: {}
  })
  window.api.discardSnapshots = async (tokens) => discarded.push(...tokens)
  store.getState().record('Copy', [{ kind: 'copy', created: '/w/a' }])
  await store
    .getState()
    .run('undo', async () => ({ kind: 'delete', path: '/w/a', snapshotToken: 'rollback' }), notify)
  assert.equal(store.getState().undoStack.length, 0)
  assert.equal(store.getState().redoStack.length, 0)
  assert.ok(discarded.includes('rollback'))
})
test('changed creations fail validation before execution and leave no stale entry', async () => {
  window.api.validateFileUndo = async () => ({
    paths: { '/w/a': { exists: true, occupied: true, fingerprint: 'changed' } },
    tokens: {}
  })
  store
    .getState()
    .record('Create', [{ kind: 'create', path: '/w/a', isDir: false, fingerprint: 'empty' }])
  let executed = false,
    message = ''
  await store.getState().run(
    'undo',
    async () => {
      executed = true
    },
    (text) => {
      message = text
    }
  )
  assert.equal(executed, false)
  assert.match(message, /changed since it was created/)
  assert.equal(store.getState().undoStack.length, 0)
})
test('tree editing blocks requests; stale workspace results release their tokens', () => {
  workspace.setState({ treeEditing: true })
  store.getState().request('undo')
  assert.equal(store.getState().pending, null)
  workspace.setState({ treeEditing: false, rootPath: '/other' })
  store.getState().record('Old delete', [{ kind: 'delete', path: '/w/a', snapshotToken: 'stale' }])
  assert.equal(store.getState().undoStack.length, 0)
  assert.ok(discarded.includes('stale'))
})
