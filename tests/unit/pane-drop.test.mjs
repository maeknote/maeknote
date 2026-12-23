import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'
const { resolvePaneDrop, relocatePanes } = await loadTs(
  'src/renderer/features/editor/utils/paneDrop.ts'
)
const pane = (id, file) => ({ id, activeTabId: file, tabIds: file ? [file] : [] })
const view = {
  id: 'v',
  activePaneId: 'a',
  tree: {
    type: 'split',
    id: 's',
    direction: 'row',
    sizes: [20, 30, 50],
    children: ['a', 'b', 'empty'].map((paneId) => ({ type: 'pane', paneId }))
  },
  panes: [pane('a', '/a.md'), pane('b', '/b.md'), pane('empty', null)]
}
const leaves = (tree) => (tree.type === 'pane' ? [tree.paneId] : tree.children.flatMap(leaves))
const source = { kind: 'pane', paneId: 'a', documentId: '/a.md', name: 'a.md' }
const file = { id: '/new.md', isDir: false }
const files = { kind: 'files', ids: [file.id], name: 'new.md' }
test('pane swaps and moves preserve entire entries, IDs, and empty slots', () => {
  for (const [target, kind] of [
    ['b', 'swap'],
    ['empty', 'move']
  ]) {
    const intent = resolvePaneDrop(view, source, target)
    assert.equal(intent.kind, kind)
    const { panes: result, tree } = relocatePanes(view, intent)
    assert.equal(
      result.find((p) => p.id === 'a'),
      view.panes[0]
    )
    assert.equal(leaves(tree)[view.panes.findIndex((p) => p.id === target)], 'a')
    assert.deepEqual(tree.sizes, [20, 30, 50])
    assert.equal(result.length, 3)
    assert.equal(result.filter((p) => !p.activeTabId).length, 1)
  }
  assert.equal(resolvePaneDrop(view, source, 'a').kind, 'same')
})
test('file resolution distinguishes replacement, empty open, and actual existing destination', () => {
  assert.equal(resolvePaneDrop(view, files, 'a', file).kind, 'replace')
  assert.equal(resolvePaneDrop(view, files, 'empty', file).kind, 'open')
  assert.deepEqual(
    resolvePaneDrop(view, { ...files, ids: ['/b.md'] }, 'a', { ...file, id: '/b.md' }),
    { kind: 'focus', targetId: 'b', documentId: '/b.md' }
  )
  assert.equal(
    resolvePaneDrop(view, files, 'a', { ...file, isDir: true, isDatabase: true }).kind,
    'replace'
  )
})
test('stale sources, tabs, folders, multiple files and missing destinations are rejected', () => {
  for (const [s, target, f] of [
    [{ ...source, documentId: '/renamed.md' }, 'b'],
    [{ kind: 'view', name: 'View' }, 'b'],
    [{ ...files, ids: ['/new.md', '/second.md'] }, 'b', file],
    [files, 'b', { ...file, isDir: true }],
    [files, 'b', undefined],
    [source, 'missing']
  ])
    assert.equal(resolvePaneDrop(view, s, target, f).kind, 'invalid')
  assert.deepEqual(
    view.panes.map((p) => p.activeTabId),
    ['/a.md', '/b.md', null]
  )
})

const { paneDropZone } = await loadTs('src/renderer/features/editor/utils/paneDrop.ts')
const size = { width: 400, height: 400 }
test('pane zones: four bands, corners to the relatively closest edge, clamps and hold', () => {
  assert.equal(paneDropZone(size, { x: 200, y: 200 }, null), 'center')
  assert.equal(paneDropZone(size, { x: 10, y: 200 }, null), 'left')
  assert.equal(paneDropZone(size, { x: 395, y: 200 }, null), 'right')
  assert.equal(paneDropZone(size, { x: 200, y: 5 }, null), 'top')
  assert.equal(paneDropZone(size, { x: 200, y: 399 }, null), 'bottom')
  assert.equal(paneDropZone(size, { x: 20, y: 5 }, null), 'top')
  // Small panes keep a 40px band; huge ones stop at 320px.
  assert.equal(paneDropZone({ width: 100, height: 100 }, { x: 38, y: 50 }, null), 'left')
  assert.equal(paneDropZone({ width: 2000, height: 800 }, { x: 310, y: 400 }, null), 'left')
  assert.equal(paneDropZone({ width: 2000, height: 800 }, { x: 330, y: 400 }, null), 'center')
  // Band is 140px (35%); the edge holds up to 148px once chosen.
  assert.equal(paneDropZone(size, { x: 135, y: 200 }, null), 'left')
  assert.equal(paneDropZone(size, { x: 145, y: 200 }, null), 'center')
  assert.equal(paneDropZone(size, { x: 145, y: 200 }, 'left'), 'left')
  assert.equal(paneDropZone(size, { x: 150, y: 200 }, 'left'), 'center')
  // The middle 30% of the pane is always center.
  assert.equal(paneDropZone(size, { x: 141, y: 141 }, null), 'center')
})

const singleView = (id, paneId, doc) => ({
  id,
  title: '',
  panes: [pane(paneId, doc)],
  activePaneId: paneId,
  tree: { type: 'pane', paneId }
})
const tab = (viewId, documentId) => ({
  kind: 'view',
  name: documentId,
  single: { viewId, documentId }
})
const at = (zone, copy = false) => ({ zone, copy, newPaneId: 'new' })
test('a single tab splits on edges, replaces in a split middle and is refused elsewhere', () => {
  const split = resolvePaneDrop(view, tab('other', '/n.md'), 'b', undefined, at('bottom'))
  assert.equal(split.kind, 'split')
  assert.equal(split.newPaneId, 'new')
  assert.equal(split.fromViewId, 'other')
  assert.equal(split.copy, false)
  assert.deepEqual(leaves(split.tree), ['a', 'b', 'new', 'empty'])
  assert.equal(
    resolvePaneDrop(view, tab('other', '/n.md'), 'b', undefined, at('right', true)).copy,
    true
  )
  const replace = resolvePaneDrop(view, tab('other', '/n.md'), 'b', undefined, at('center'))
  assert.deepEqual([replace.kind, replace.fromViewId], ['replace', 'other'])
  assert.equal(
    resolvePaneDrop(view, tab('other', '/n.md'), 'empty', undefined, at('left')).kind,
    'open'
  )
  assert.equal(
    resolvePaneDrop(view, tab('other', '/b.md'), 'a', undefined, at('left')).kind,
    'focus'
  )
  const lone = singleView('one', 'p', '/one.md')
  assert.equal(
    resolvePaneDrop(lone, tab('two', '/two.md'), 'p', undefined, at('center')).reason,
    'Drop on an edge to split'
  )
  assert.equal(
    resolvePaneDrop(lone, tab('two', '/two.md'), 'p', undefined, at('left')).kind,
    'split'
  )
  assert.equal(
    resolvePaneDrop(lone, tab('one', '/one.md'), 'p', undefined, at('left')).kind,
    'same'
  )
  assert.equal(
    resolvePaneDrop(lone, files, 'p', file, at('center')).kind,
    'replace',
    'Explorer middle keeps replacing'
  )
  assert.equal(
    resolvePaneDrop(lone, { kind: 'view', name: 'View' }, 'p', undefined, at('left')).reason,
    'Reorder tabs in the tab bar'
  )
})

test('four panes refuse new edges but still allow pane grips to move', () => {
  const full = {
    ...view,
    panes: [...view.panes.slice(0, 2), pane('c', '/c.md'), pane('d', '/d.md')],
    tree: {
      ...view.tree,
      sizes: [25, 25, 25, 25],
      children: ['a', 'b', 'c', 'd'].map((paneId) => ({ type: 'pane', paneId }))
    }
  }
  const refused = resolvePaneDrop(full, files, 'b', file, at('top'))
  assert.deepEqual(
    [refused.kind, refused.reason, refused.edge],
    ['invalid', 'Up to 4 panes in a split', 'top']
  )
  assert.equal(resolvePaneDrop(full, files, 'b', file, at('center')).kind, 'replace')
  const moved = resolvePaneDrop(full, source, 'c', undefined, at('bottom'))
  assert.equal(moved.kind, 'relocate')
  assert.deepEqual(leaves(moved.tree), ['b', 'c', 'a', 'd'])
  assert.equal(
    resolvePaneDrop(full, source, 'b', undefined, at('left')).kind,
    'same',
    'No change is same'
  )
  assert.equal(resolvePaneDrop(full, source, 'a', undefined, at('left')).kind, 'same')
})
