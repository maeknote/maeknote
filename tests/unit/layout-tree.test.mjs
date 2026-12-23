import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'
const tree = await loadTs('src/shared/layoutTree.ts')
const { parseTabSession } = await loadTs('src/shared/tabSession.ts')
const {
  presetTree,
  matchPreset,
  insertPane,
  removePane,
  movePane,
  swapPanes,
  paneOrder,
  normalizeTree,
  setSizes,
  treeShape,
  reconcileTree,
  isValidTree,
  splitPaneInto
} = tree
const leaf = (paneId) => ({ type: 'pane', paneId })
const split = (direction, children, sizes, id = `s-${direction}-${children.length}`) => ({
  type: 'split',
  id,
  direction,
  sizes: sizes ?? children.map(() => 100 / children.length),
  children
})

test('every preset builds a tree that matches back to its name', () => {
  for (const [preset, count] of [
    ['single', 1],
    ['columns-2', 2],
    ['columns-3', 3],
    ['rows-2', 2],
    ['rows-3', 3],
    ['grid-2x2', 4]
  ]) {
    const ids = ['a', 'b', 'c', 'd'].slice(0, count)
    const built = presetTree(preset, ids)
    assert.equal(matchPreset(built), preset)
    assert.deepEqual(paneOrder(built), ids)
    assert.equal(isValidTree(built, ids), true)
  }
  const grid = presetTree('grid-2x2', ['a', 'b', 'c', 'd'], {
    'grid-2x2': [30, 70],
    'grid-2x2-row-0': [25, 75],
    'grid-2x2-row-1': [60, 40]
  })
  assert.deepEqual(grid.sizes, [30, 70])
  assert.deepEqual(grid.children[0].sizes, [25, 75])
  assert.deepEqual(grid.children[1].sizes, [60, 40])
  assert.equal(
    matchPreset(split('row', [leaf('a'), split('column', [leaf('b'), leaf('c')])])),
    null
  )
})

test('insertPane adds a sibling in the same direction and nests in the other', () => {
  const row = split('row', [leaf('a'), leaf('b')], [40, 60])
  const sibling = insertPane(row, 'b', 'right', 'n')
  assert.equal(treeShape(sibling), 'row(a,b,n)')
  assert.deepEqual(sibling.sizes, [40, 30, 30])
  const before = insertPane(row, 'a', 'left', 'n')
  assert.equal(treeShape(before), 'row(n,a,b)')
  // Two Columns, drop below the right pane.
  const nested = insertPane(row, 'b', 'bottom', 'n')
  assert.equal(treeShape(nested), 'row(a,column(b,n))')
  assert.deepEqual(nested.sizes, [40, 60])
  assert.deepEqual(nested.children[1].sizes, [50, 50])
  assert.equal(treeShape(insertPane(nested, 'n', 'top', 'm')), 'row(a,column(b,m,n))')
  assert.equal(treeShape(insertPane(leaf('a'), 'a', 'top', 'n')), 'column(n,a)')
  assert.equal(insertPane(row, 'missing', 'left', 'n'), row)
  // Same input, same tree: preview and drop must agree.
  assert.deepEqual(insertPane(row, 'b', 'bottom', 'n'), nested)
})

test('removePane collapses one-child splits, flattens, and hands its share on', () => {
  const nested = split(
    'row',
    [leaf('a'), split('column', [leaf('b'), split('row', [leaf('c'), leaf('d')])])],
    [50, 50]
  )
  const without = removePane(nested, 'b')
  assert.equal(treeShape(without), 'row(a,c,d)')
  assert.equal(Math.round(without.sizes.reduce((sum, size) => sum + size, 0)), 100)
  const row = split('row', [leaf('a'), leaf('b'), leaf('c')], [20, 30, 50])
  assert.deepEqual(removePane(row, 'b').sizes, [50, 50])
  assert.deepEqual(removePane(row, 'a').sizes, [50, 50])
  assert.equal(treeShape(removePane(split('row', [leaf('a'), leaf('b')]), 'a')), 'b')
  assert.equal(removePane(leaf('a'), 'a'), null)
})

test('movePane and swapPanes keep pane IDs; normalize repairs sizes and nesting', () => {
  const row = split('row', [leaf('a'), leaf('b'), leaf('c')])
  assert.equal(treeShape(movePane(row, 'a', 'c', 'bottom')), 'row(b,column(c,a))')
  assert.equal(treeShape(movePane(row, 'a', 'a', 'left')), treeShape(row))
  assert.equal(treeShape(swapPanes(row, 'a', 'c')), 'row(c,b,a)')
  const messy = split(
    'row',
    [leaf('a'), split('row', [leaf('b'), leaf('c')], [1, 3]), split('column', [leaf('d')])],
    [50, -1, 50]
  )
  const clean = normalizeTree(messy)
  assert.equal(treeShape(clean), 'row(a,b,c,d)')
  assert.equal(Math.round(clean.sizes.reduce((sum, size) => sum + size, 0)), 100)
  const sized = setSizes(row, row.id, [10, 20, 70])
  assert.deepEqual(sized.sizes, [10, 20, 70])
  assert.equal(setSizes(sized, row.id, [10, 20, 70]), sized, 'Equal sizes keep identity')
  assert.equal(setSizes(row, row.id, [10, NaN, 70]), row)
})

test('reconcileTree follows pane membership without losing the shape', () => {
  const shape = split('row', [leaf('a'), split('column', [leaf('b'), leaf('c')])])
  assert.equal(reconcileTree(shape, ['a', 'b', 'c']), shape)
  assert.equal(treeShape(reconcileTree(shape, ['a', 'c'])), 'row(a,c)')
  assert.equal(treeShape(reconcileTree(shape, ['a', 'b', 'c', 'd'])), 'row(a,column(b,c),d)')
  assert.equal(treeShape(reconcileTree(shape, ['x'])), 'x')
  assert.equal(treeShape(reconcileTree(undefined, ['a', 'b'])), 'row(a,b)')
})

const tabs = ['a', 'b', 'c', 'd'].map((id) => ({
  id,
  name: id,
  parentName: '',
  isEphemeral: false
}))
const pane = (id, doc) => ({ id, tabIds: doc ? [doc] : [], activeTabId: doc })
test('session v7 round-trips trees; v6 converts sizes; broken trees fall back to a row', () => {
  const custom = split(
    'row',
    [leaf('p1'), split('column', [leaf('p2'), leaf('p3')], [30, 70], 's2')],
    [40, 60],
    's1'
  )
  const session = {
    version: 7,
    tabs,
    viewGroups: [
      {
        id: 'v',
        title: '',
        panes: [pane('p1', 'a'), pane('p2', 'b'), pane('p3', 'c')],
        activePaneId: 'p2',
        tree: custom
      }
    ],
    activeViewGroupId: 'v'
  }
  const parsed = parseTabSession(session)
  assert.deepEqual(parsed.viewGroups[0].tree, custom)
  assert.deepEqual(parseTabSession(parsed), parsed)
  const legacy = parseTabSession({
    version: 6,
    tabs,
    viewGroups: [
      {
        id: 'g',
        title: '',
        layout: 'grid-2x2',
        panes: [pane('q1', 'a'), pane('q2', 'b'), pane('q3', 'c'), pane('q4', 'd')],
        activePaneId: 'q1',
        sizes: { 'grid-2x2': [30, 70], 'grid-2x2-row-1': [60, 40] }
      }
    ],
    activeViewGroupId: 'g'
  })
  const grid = legacy.viewGroups[0].tree
  assert.equal(matchPreset(grid), 'grid-2x2')
  assert.deepEqual(grid.sizes, [30, 70])
  assert.deepEqual(grid.children[1].sizes, [60, 40])
  assert.deepEqual(paneOrder(grid), ['q1', 'q2', 'q3', 'q4'])
  const broken = parseTabSession({
    ...session,
    viewGroups: [{ ...session.viewGroups[0], tree: split('row', [leaf('p1'), leaf('ghost')]) }]
  })
  assert.equal(treeShape(broken.viewGroups[0].tree), 'row(p1,p2,p3)')
})

test('splitPaneInto divides one pane in place and respects the cap', () => {
  const row = split('row', [leaf('a'), leaf('b')], [60, 40], 'root')
  const columns = splitPaneInto(row, 'b', 'columns-2', ['n1'])
  assert.equal(treeShape(columns), 'row(a,b,n1)', 'Same direction flattens')
  assert.deepEqual(
    columns.sizes.map((size) => Math.round(size)),
    [60, 20, 20]
  )
  const rows = splitPaneInto(row, 'b', 'rows-2', ['n1'])
  assert.equal(treeShape(rows), 'row(a,column(b,n1))')
  assert.deepEqual(rows.sizes, [60, 40], 'Other panes keep their share')
  const grid = splitPaneInto(leaf('a'), 'a', 'grid-2x2', ['n1', 'n2', 'n3'])
  assert.equal(treeShape(grid), 'column(row(a,n1),row(n2,n3))')
  assert.ok(isValidTree(grid, ['a', 'n1', 'n2', 'n3']))
  assert.equal(splitPaneInto(row, 'a', 'grid-2x2', ['n1', 'n2', 'n3']), row, 'Five panes refused')
  assert.equal(splitPaneInto(row, 'a', 'columns-2', ['b']), row, 'Duplicate ID refused')
  assert.equal(splitPaneInto(row, 'x', 'columns-2', ['n1']), row, 'Unknown pane refused')
  const nested = splitPaneInto(rows, 'a', 'rows-2', ['n2'])
  assert.ok(isValidTree(nested, ['a', 'n2', 'b', 'n1']), 'Split IDs stay unique')
})
