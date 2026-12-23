import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'

const { rootKey, sameRoots, reconcileWatchers } = await loadTs('src/main/fs/watchRoots.ts')

const root = (path, kind = 'expanded-folder', maxDepth = 1) => ({ path, kind, maxDepth })

test('root identity ignores provenance but not depth', () => {
  // The same path added as an open file and as an expanded folder is one
  // watcher, so `kind` must not split it into two.
  assert.equal(rootKey(root('/w/a', 'open-file', 1)), rootKey(root('/w/a', 'expanded-folder', 1)))
  // Depth genuinely changes what chokidar observes.
  assert.notEqual(rootKey(root('/w/a', 'open-file', 0)), rootKey(root('/w/a', 'open-file', 1)))
})

test('sameRoots ignores ordering and duplicates', () => {
  assert.equal(sameRoots([root('/w/a'), root('/w/b')], [root('/w/b'), root('/w/a')]), true)
  assert.equal(sameRoots([root('/w/a'), root('/w/a')], [root('/w/a')]), true)
  assert.equal(sameRoots([root('/w/a')], [root('/w/a'), root('/w/b')]), false)
  assert.equal(sameRoots([], []), true)
})

test('sameRoots separates roots that differ only by depth', () => {
  const shallow = [{ path: '/w', kind: 'workspace-root', maxDepth: 1 }]
  const recursive = [{ path: '/w', kind: 'workspace-root' }]
  assert.equal(sameRoots(shallow, recursive), false)
})

test('an unchanged policy reuses every watcher and retires none', () => {
  let created = 0
  const roots = [root('/w/a'), root('/w/b')]
  const first = reconcileWatchers(new Map(), roots, () => ({ id: created++ }))
  assert.equal(created, 2)

  const second = reconcileWatchers(first.next, roots, () => ({ id: created++ }))
  assert.equal(created, 2, 'no watcher should be recreated for an unchanged policy')
  assert.deepEqual(second.retired, [], 'nothing should be closed')
  for (const [key, watcher] of first.next) {
    assert.equal(second.next.get(key), watcher, 'watcher instance must be the same object')
  }
})

test('adding a root leaves existing watchers untouched', () => {
  let created = 0
  const before = reconcileWatchers(new Map(), [root('/w/a')], () => ({ id: created++ }))
  const kept = before.next.get(rootKey(root('/w/a')))

  const after = reconcileWatchers(before.next, [root('/w/a'), root('/w/b')], () => ({
    id: created++
  }))
  assert.equal(created, 2, 'only the new root should be created')
  assert.equal(after.next.get(rootKey(root('/w/a'))), kept, 'existing watcher must survive')
  assert.deepEqual(after.retired, [], 'adding a root must not close anything')
})

test('removing a root retires exactly that watcher', () => {
  let created = 0
  const before = reconcileWatchers(new Map(), [root('/w/a'), root('/w/b')], () => ({
    id: created++
  }))
  const doomed = before.next.get(rootKey(root('/w/b')))

  const after = reconcileWatchers(before.next, [root('/w/a')], () => ({ id: created++ }))
  assert.equal(created, 2, 'the surviving root must not be recreated')
  assert.deepEqual(after.retired, [doomed], 'only the dropped root should be closed')
  assert.equal(after.next.size, 1)
})

test('duplicate roots in one policy create a single watcher', () => {
  let created = 0
  const { next, retired } = reconcileWatchers(
    new Map(),
    [root('/w/a', 'open-file'), root('/w/a', 'expanded-folder')],
    () => ({ id: created++ })
  )
  assert.equal(created, 1)
  assert.equal(next.size, 1)
  assert.deepEqual(retired, [])
})

test('registry shares roots and retires a watcher only on the last release', async () => {
  const { WatcherRegistry } = await loadTs('src/main/fs/watchRoots.ts')
  const registry = new WatcherRegistry()
  let created = 0
  const make = () => ({ id: ++created })
  const a = root('/w/note', 'open-file', 0)
  const watcher = registry.acquire('window-1', a, make)
  assert.equal(registry.acquire('window-2', a, make), watcher)
  assert.equal(registry.acquire('window-1', a, make), watcher)
  assert.equal(created, 1)
  assert.equal(registry.release('window-2', rootKey(a)), undefined)
  assert.equal(registry.entries.size, 1)
  assert.equal(registry.release('window-1', rootKey(a)), watcher)
  assert.equal(registry.entries.size, 0)
  assert.notEqual(registry.acquire('window-3', a, make), watcher)
  assert.equal(created, 2)
})

test('registry releases only the roots a session drops', async () => {
  const { WatcherRegistry } = await loadTs('src/main/fs/watchRoots.ts')
  const registry = new WatcherRegistry()
  const a = root('/w/a')
  const b = root('/w/b')
  const first = registry.acquire('1', a, () => ({}))
  registry.acquire('2', a, () => ({}))
  const second = registry.acquire('1', b, () => ({}))
  assert.equal(registry.release('1', rootKey(b)), second)
  assert.equal(
    registry.acquire('2', a, () => ({})),
    first
  )
  assert.deepEqual([...registry.entries.keys()], [rootKey(a)])
})
