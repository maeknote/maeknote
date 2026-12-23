import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { loadTs } from '../lib/loadTs.mjs'

const { applyChanges } = await loadTs('src/renderer/features/explorer/utils/surgicalUpdate.ts', {
  alias: { '@shared': resolve(process.cwd(), 'src/shared') }
})

const ROOT = '/w'

function node(relative, isDir = false, extra = {}) {
  const id = `${ROOT}/${relative}`
  const parentPath = id.slice(0, id.lastIndexOf('/'))
  return {
    id,
    name: id.slice(id.lastIndexOf('/') + 1),
    parent: parentPath === ROOT ? null : parentPath,
    isDir,
    ...extra
  }
}

const add = (n) => ({ op: 'add', node: n, isDir: n.isDir })
const del = (path, isDir = false) => ({ op: 'delete', path, isDir })
const batch = (changes) => ({ rootPath: ROOT, seq: 1, changes })

// ---------------------------------------------------------------------------
// Reference implementation: the per-change loop that shipped before the
// batched rewrite. Kept verbatim so the new code can be checked against it.
// ---------------------------------------------------------------------------

function referenceApplyChanges(files, changeList) {
  const result = [...files]
  let added = 0
  let deleted = 0
  const orphanParentSet = new Set()
  const indexById = new Map()
  result.forEach((n, i) => indexById.set(n.id, i))

  const rebuild = () => {
    indexById.clear()
    result.forEach((n, i) => indexById.set(n.id, i))
  }

  const compareNodes = (a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase())
  }

  const findInsertionPoint = (arr, n) => {
    const parentPath = n.parent
    let siblingStart = -1
    let siblingEnd = arr.length
    for (let i = 0; i < arr.length; i++) {
      if (arr[i].parent === parentPath) {
        if (siblingStart === -1) siblingStart = i
        siblingEnd = i + 1
      }
    }
    if (siblingStart === -1) {
      if (parentPath === null) return arr.length
      for (let i = 0; i < arr.length; i++) if (arr[i].id === parentPath) return i + 1
      return arr.length
    }
    let start = siblingStart
    let end = siblingEnd
    while (start < end) {
      const mid = Math.floor((start + end) / 2)
      if (arr[mid].parent !== parentPath) {
        start = mid + 1
        continue
      }
      if (compareNodes(n, arr[mid]) < 0) end = mid
      else start = mid + 1
    }
    return start
  }

  for (const change of changeList.changes) {
    if (change.op === 'delete') {
      if (!change.path) continue
      const indices = []
      const exact = indexById.get(change.path)
      if (exact !== undefined) indices.push(exact)
      const withSlash = change.path + '/'
      for (let i = 0; i < result.length; i++) {
        if (result[i].id.startsWith(withSlash)) indices.push(i)
      }
      indices.sort((a, b) => b - a)
      for (const idx of indices) {
        const removed = result.splice(idx, 1)[0]
        indexById.delete(removed.id)
        deleted++
      }
      rebuild()
    } else if (change.op === 'add') {
      if (!change.node) continue
      const existingIndex = indexById.get(change.node.id)
      if (existingIndex !== undefined) {
        const existing = result[existingIndex]
        const nextNode = { ...existing, ...change.node }
        if (existing.isDatabase !== nextNode.isDatabase) {
          result[existingIndex] = nextNode
        }
        continue
      }
      const insertIdx = findInsertionPoint(result, change.node)
      result.splice(insertIdx, 0, change.node)
      rebuild()
      added++
      const parentId = change.node.parent
      if (parentId !== null && !indexById.has(parentId)) orphanParentSet.add(parentId)
    }
  }

  return { files: result, added, deleted, orphanParents: Array.from(orphanParentSet) }
}

/**
 * Compare against the reference implementation.
 *
 * `files` and `orphanParents` must match exactly — they are what the store
 * consumes. Array order is not compared: nothing downstream depends on it,
 * since both projections re-sort.
 *
 * `added`/`deleted` are checked as *net* effect against the input, not against
 * the reference's running tally. The reference counted intermediate churn, so a
 * node added and then removed by a later folder delete in the same batch scored
 * one add and one delete despite never surviving. Nothing reads these counts,
 * and net effect is what the field names claim.
 */
function assertSameResult(actual, expected, message, input) {
  assert.deepEqual(
    actual.files.map((f) => f.id).sort(),
    expected.files.map((f) => f.id).sort(),
    `${message}: surviving node ids`
  )
  // orphanParents drives a partial rescan, so a spurious entry costs real work.
  // The reference evaluated it per change and could therefore report a parent
  // that a later delete in the same batch removed — asking main to rescan a
  // folder that no longer exists. The batched version never reports those, so
  // it must be a subset, and anything it drops must be a path the batch deleted.
  const actualOrphans = new Set(actual.orphanParents)
  const expectedOrphans = new Set(expected.orphanParents)
  const survivingIds = new Set(expected.files.map((f) => f.id))
  for (const orphan of actualOrphans) {
    assert.ok(expectedOrphans.has(orphan), `${message}: unexpected orphan ${orphan}`)
  }
  for (const orphan of expectedOrphans) {
    if (actualOrphans.has(orphan)) continue
    assert.ok(
      !survivingIds.has(orphan),
      `${message}: dropped orphan ${orphan} that still exists — it must be rescanned`
    )
  }

  const beforeIds = new Set(input.map((f) => f.id))
  const afterIds = new Set(expected.files.map((f) => f.id))
  const netAdded = [...afterIds].filter((id) => !beforeIds.has(id)).length
  const netDeleted = [...beforeIds].filter((id) => !afterIds.has(id)).length
  assert.equal(actual.added, netAdded, `${message}: net added count`)
  assert.equal(actual.deleted, netDeleted, `${message}: net deleted count`)
}

// ---------------------------------------------------------------------------

const baseTree = [
  node('notes', true),
  node('notes/a.md'),
  node('notes/b.md'),
  node('notes/deep', true),
  node('notes/deep/c.md'),
  node('archive', true),
  node('archive/old.md'),
  node('top.md')
]

test('deleting a folder removes it and every descendant', () => {
  const changes = batch([del(`${ROOT}/notes`, true)])
  const actual = applyChanges(baseTree, changes)
  assertSameResult(actual, referenceApplyChanges(baseTree, changes), 'folder delete', baseTree)
  assert.deepEqual(
    actual.files.map((f) => f.id).sort(),
    [`${ROOT}/archive`, `${ROOT}/archive/old.md`, `${ROOT}/top.md`].sort()
  )
})

test('adds are idempotent — re-adding an existing id does not duplicate it', () => {
  const changes = batch([add(node('notes/a.md')), add(node('notes/a.md'))])
  const actual = applyChanges(baseTree, changes)
  assertSameResult(actual, referenceApplyChanges(baseTree, changes), 're-add', baseTree)
  assert.equal(
    actual.files.filter((f) => f.id === `${ROOT}/notes/a.md`).length,
    1,
    'orphan rescan depends on repeated adds being safe'
  )
  assert.equal(actual.added, 0)
})

test('re-adding an existing id refreshes note-like flags', () => {
  const before = [node('m', true)]
  const changes = batch([add(node('m', true, { isDatabase: true }))])
  const actual = applyChanges(before, changes)
  assertSameResult(actual, referenceApplyChanges(before, changes), 'flag refresh', before)
  assert.equal(actual.files.find((f) => f.id === `${ROOT}/m`).isDatabase, true)
})

test('an unchanged re-add keeps the same node object', () => {
  const existing = node('m', true, { isDatabase: true })
  const actual = applyChanges([existing], batch([add(node('m', true, { isDatabase: true }))]))
  assert.equal(
    actual.files[0],
    existing,
    'replacing an unchanged node would re-render the tree for nothing'
  )
})

test('a node whose parent is missing is reported as an orphan', () => {
  const before = [node('top.md')]
  const changes = batch([add(node('ghost/child.md'))])
  const actual = applyChanges(before, changes)
  assertSameResult(actual, referenceApplyChanges(before, changes), 'orphan', before)
  assert.deepEqual(actual.orphanParents, [`${ROOT}/ghost`])
})

test('a parent added in the same batch is not an orphan', () => {
  const before = [node('top.md')]
  const changes = batch([add(node('fresh', true)), add(node('fresh/child.md'))])
  const actual = applyChanges(before, changes)
  assertSameResult(actual, referenceApplyChanges(before, changes), 'parent in batch', before)
  assert.deepEqual(actual.orphanParents, [], 'the parent arrived in this batch')
})

test('root-level nodes are never orphans', () => {
  const actual = applyChanges([], batch([add(node('top.md'))]))
  assert.deepEqual(actual.orphanParents, [])
})

test('delete then re-add within one batch keeps the node', () => {
  const changes = batch([del(`${ROOT}/notes/a.md`), add(node('notes/a.md'))])
  const actual = applyChanges(baseTree, changes)
  assertSameResult(actual, referenceApplyChanges(baseTree, changes), 'delete then add', baseTree)
  assert.ok(actual.files.some((f) => f.id === `${ROOT}/notes/a.md`))
})

test('deleting a folder also drops adds targeting its descendants', () => {
  // EventDam orders deletes before adds, so a folder delete in the same batch
  // must win over a stale add underneath it.
  const changes = batch([del(`${ROOT}/notes`, true), add(node('archive/new.md'))])
  const actual = applyChanges(baseTree, changes)
  assertSameResult(
    actual,
    referenceApplyChanges(baseTree, changes),
    'delete folder + unrelated add',
    baseTree
  )
  assert.ok(actual.files.some((f) => f.id === `${ROOT}/archive/new.md`))
  assert.ok(!actual.files.some((f) => f.id.startsWith(`${ROOT}/notes`)))
})

test('a folder delete discards adds queued earlier in the same batch', () => {
  // EventDam normally orders deletes first, but app-initiated operations emit
  // change lists directly, so an add can precede the delete of its ancestor.
  const before = [node('top.md')]
  const changes = batch([
    add(node('doomed', true)),
    add(node('doomed/child.md')),
    del(`${ROOT}/doomed`, true)
  ])
  const actual = applyChanges(before, changes)
  assertSameResult(
    actual,
    referenceApplyChanges(before, changes),
    'add then delete ancestor',
    before
  )
  assert.ok(
    !actual.files.some((f) => f.id.startsWith(`${ROOT}/doomed`)),
    'the later delete must win over the earlier adds'
  )
})

test('a delete for a path that is not in the tree is a no-op', () => {
  const changes = batch([del(`${ROOT}/nope.md`)])
  const actual = applyChanges(baseTree, changes)
  assertSameResult(actual, referenceApplyChanges(baseTree, changes), 'missing delete', baseTree)
  assert.equal(actual.deleted, 0)
})

test('a delete does not touch paths that merely share a name prefix', () => {
  const before = [node('notes', true), node('notes/a.md'), node('notes-archive', true)]
  const changes = batch([del(`${ROOT}/notes`, true)])
  const actual = applyChanges(before, changes)
  assertSameResult(actual, referenceApplyChanges(before, changes), 'prefix safety', before)
  assert.ok(
    actual.files.some((f) => f.id === `${ROOT}/notes-archive`),
    'notes-archive is a sibling, not a descendant'
  )
})

test('changes without a payload are skipped', () => {
  const changes = batch([{ op: 'delete' }, { op: 'add' }])
  const actual = applyChanges(baseTree, changes)
  assertSameResult(actual, referenceApplyChanges(baseTree, changes), 'malformed changes', baseTree)
  assert.equal(actual.files.length, baseTree.length)
})

test('the input array is never mutated', () => {
  const before = baseTree.map((n) => n.id)
  applyChanges(baseTree, batch([del(`${ROOT}/notes`, true), add(node('x.md'))]))
  assert.deepEqual(
    baseTree.map((n) => n.id),
    before
  )
})

test('randomized batches agree with the previous implementation', () => {
  let seed = 20260820
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }
  const pick = (arr) => arr[Math.floor(rand() * arr.length)]

  const paths = [
    'notes',
    'notes/a.md',
    'notes/b.md',
    'notes/deep',
    'notes/deep/c.md',
    'archive',
    'archive/old.md',
    'ghost/child.md',
    'top.md',
    'fresh',
    'fresh/new.md'
  ]

  for (let round = 0; round < 300; round++) {
    const tree = baseTree.filter(() => rand() > 0.3)
    const changes = []
    const count = 1 + Math.floor(rand() * 6)
    for (let i = 0; i < count; i++) {
      const relative = pick(paths)
      const isDir = !relative.endsWith('.md')
      if (rand() < 0.4) changes.push(del(`${ROOT}/${relative}`, isDir))
      else changes.push(add(node(relative, isDir, rand() < 0.2 ? { isDatabase: true } : {})))
    }
    // EventDam guarantees deletes precede adds, but app-initiated operations
    // emit change lists directly, so exercise both orderings.
    if (rand() < 0.5) {
      changes.sort((a, b) => (a.op === b.op ? 0 : a.op === 'delete' ? -1 : 1))
    }

    const list = batch(changes)
    assertSameResult(
      applyChanges(tree, list),
      referenceApplyChanges(tree, list),
      `round ${round} (${JSON.stringify(changes.map((c) => `${c.op}:${c.path ?? c.node.id}`))})`,
      tree
    )
  }
})

// ---------------------------------------------------------------------------
// Batch ordering and recovery rescans
// ---------------------------------------------------------------------------

const { isStaleBatch } = await loadTs('src/renderer/features/explorer/utils/surgicalUpdate.ts', {
  alias: { '@shared': resolve(process.cwd(), 'src/shared') }
})
const { rescanDirectoryShallow, scanDirectoryAsync } = await loadTs('src/main/fs/fileSystem.ts')
const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import('node:fs')
const { tmpdir } = await import('node:os')
const { join } = await import('node:path')

test('isStaleBatch only compares seq within one watcher session', () => {
  const cursor = { seq: 5, sessionId: 'watch-a' }
  const list = (seq, sessionId) => ({ rootPath: ROOT, seq, sessionId, changes: [] })
  assert.equal(isStaleBatch(list(5, 'watch-a'), cursor), true)
  assert.equal(isStaleBatch(list(4, 'watch-a'), cursor), true)
  assert.equal(isStaleBatch(list(6, 'watch-a'), cursor), false)
  // A restarted watcher counts from 1 again and must not be dropped.
  assert.equal(isStaleBatch(list(1, 'watch-b'), cursor), false)
  // Batches without a session fall back to the plain seq check.
  assert.equal(isStaleBatch(list(3, undefined), cursor), true)
})

test('rescanDirectoryShallow re-adds the missing folder chain before its children', async () => {
  const root = mkdtempSync(join(tmpdir(), 'maek-rescan-'))
  try {
    mkdirSync(join(root, 'a', 'b'), { recursive: true })
    writeFileSync(join(root, 'a', 'b', 'note.md'), '')
    const result = await rescanDirectoryShallow(join(root, 'a', 'b'), root)
    const ids = result.changes.map((change) => change.node.id)
    assert.deepEqual(ids, [join(root, 'a'), join(root, 'a', 'b'), join(root, 'a', 'b', 'note.md')])
    assert.equal(result.changes[0].node.parent, null)
    assert.equal(result.changes[1].node.parent, join(root, 'a'))

    // Applying the rescan to a tree that only holds the orphan child heals it.
    const healed = applyChanges(
      [
        {
          id: join(root, 'a', 'b', 'note.md'),
          name: 'note.md',
          parent: join(root, 'a', 'b'),
          isDir: false
        }
      ],
      { ...result, rootPath: root }
    )
    assert.deepEqual(healed.orphanParents, [])
    assert.equal(healed.files.length, 3)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('scanDirectoryAsync startPath returns a subtree with workspace parent ids', async () => {
  const root = mkdtempSync(join(tmpdir(), 'maek-subtree-'))
  try {
    mkdirSync(join(root, 'moved', 'inner'), { recursive: true })
    writeFileSync(join(root, 'moved', 'top.md'), '')
    writeFileSync(join(root, 'moved', 'inner', 'deep.md'), '')
    writeFileSync(join(root, 'outside.md'), '')
    const nodes = await scanDirectoryAsync(root, { startPath: join(root, 'moved') })
    const byId = new Map(nodes.map((n) => [n.id, n.parent]))
    assert.equal(byId.size, 3)
    assert.equal(byId.get(join(root, 'moved', 'top.md')), join(root, 'moved'))
    assert.equal(byId.get(join(root, 'moved', 'inner')), join(root, 'moved'))
    assert.equal(byId.get(join(root, 'moved', 'inner', 'deep.md')), join(root, 'moved', 'inner'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------------
// Periodic tree/disk reconcile
// ---------------------------------------------------------------------------

const { reconcileDirectories } = await loadTs('src/main/fs/fileSystem.ts')
const { collectReconcileDirectories } = await loadTs(
  'src/renderer/features/explorer/utils/treeReconcile.ts',
  { alias: { '@shared': resolve(process.cwd(), 'src/shared') } }
)

test('collectReconcileDirectories pairs root and known folders with their children', () => {
  const tree = [node('a', true), node('a/x.md'), node('top.md'), node('b', true)]
  const dirs = collectReconcileDirectories(tree, ROOT, [`${ROOT}/a`, `${ROOT}/gone`, `${ROOT}/a`])
  assert.deepEqual(dirs, [
    { path: ROOT, knownChildren: [`${ROOT}/a`, `${ROOT}/top.md`, `${ROOT}/b`] },
    { path: `${ROOT}/a`, knownChildren: [`${ROOT}/a/x.md`] }
  ])
  assert.deepEqual(
    collectReconcileDirectories(tree, ROOT, [`${ROOT}/a`], { includeRoot: false }).map(
      (d) => d.path
    ),
    [`${ROOT}/a`]
  )
})

test('reconcileDirectories reports drift both ways and brings new folders with their subtree', async () => {
  const root = mkdtempSync(join(tmpdir(), 'maek-reconcile-'))
  try {
    mkdirSync(join(root, 'kept'))
    mkdirSync(join(root, 'fresh', 'inner'), { recursive: true })
    writeFileSync(join(root, 'fresh', 'inner', 'deep.md'), '')
    writeFileSync(join(root, 'kept', 'new.md'), '')

    const result = await reconcileDirectories(root, [
      { path: root, knownChildren: [join(root, 'kept'), join(root, 'vanished.md')] },
      { path: join(root, 'kept'), knownChildren: [] },
      // Unreadable folders are skipped, never emptied.
      { path: join(root, 'missing'), knownChildren: [join(root, 'missing', 'a.md')] },
      // Outside the workspace: ignored.
      { path: tmpdir(), knownChildren: [] }
    ])

    const ops = result.changes.map((c) => `${c.op}:${(c.path ?? c.node.id).slice(root.length)}`)
    // Deletes first; adds shallowest first (same-depth order follows readdir).
    assert.equal(ops[0], 'delete:/vanished.md')
    assert.deepEqual(ops.slice(1).sort(), [
      'add:/fresh',
      'add:/fresh/inner',
      'add:/fresh/inner/deep.md',
      'add:/kept/new.md'
    ])
    const depths = ops.slice(1).map((op) => op.split('/').length)
    assert.deepEqual(
      depths,
      [...depths].sort((a, b) => a - b)
    )

    // Applied to the tree that was sent, the result matches disk.
    const tree = [
      { id: join(root, 'kept'), name: 'kept', parent: null, isDir: true },
      { id: join(root, 'vanished.md'), name: 'vanished.md', parent: null, isDir: false }
    ]
    const next = applyChanges(tree, { ...result, rootPath: root })
    assert.deepEqual(next.orphanParents, [])
    assert.deepEqual(next.files.map((n) => n.id.slice(root.length)).sort(), [
      '/fresh',
      '/fresh/inner',
      '/fresh/inner/deep.md',
      '/kept',
      '/kept/new.md'
    ])

    // A tree already in sync produces no changes.
    const again = await reconcileDirectories(root, [
      { path: root, knownChildren: [join(root, 'kept'), join(root, 'fresh')] },
      { path: join(root, 'kept'), knownChildren: [join(root, 'kept', 'new.md')] }
    ])
    assert.deepEqual(again.changes, [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
