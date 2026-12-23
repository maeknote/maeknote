import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'

const { assignDocumentToPane, changeViewLayout, findDocumentView } = await loadTs(
  'src/renderer/features/editor/utils/viewGroups.ts'
)

test('layout changes preserve the active document and report displaced documents', () => {
  const view = {
    id: 'v1',
    kind: 'split',
    layout: 'columns-3',
    activePaneId: 'p3',
    panes: [
      { id: 'p1', documentId: 'a' },
      { id: 'p2', documentId: 'b' },
      { id: 'p3', documentId: 'c' }
    ]
  }
  const result = changeViewLayout(view, 'columns-2', () => 'new')
  assert.deepEqual(
    result.view.panes.map((pane) => pane.documentId),
    ['a', 'c']
  )
  assert.deepEqual(result.displaced, ['b'])
  assert.equal(result.view.activePaneId, 'p3')
  const single = changeViewLayout(view, 'single', () => 'new')
  assert.equal(single.view.pane.documentId, 'c')
  assert.deepEqual(single.displaced, ['a', 'b'])
  assert.equal(view.panes.length, 3)
})

test('a document already in a split is focused without duplication', () => {
  const view = {
    id: 'v',
    kind: 'split',
    layout: 'columns-2',
    activePaneId: 'p1',
    panes: [
      { id: 'p1', documentId: 'a' },
      { id: 'p2', documentId: 'b' }
    ]
  }
  const result = assignDocumentToPane(view, 'p1', 'b')
  assert.equal(result.view.activePaneId, 'p2')
  assert.deepEqual(
    result.view.panes.map((pane) => pane.documentId),
    ['a', 'b']
  )
  assert.equal(assignDocumentToPane(view, 'p1', 'c').displaced, 'a')
})

test('document activation prefers current view then its single view', () => {
  const split = {
    id: 'split',
    kind: 'split',
    layout: 'columns-2',
    activePaneId: 'p1',
    panes: [
      { id: 'p1', documentId: 'a' },
      { id: 'p2', documentId: 'b' }
    ]
  }
  const single = { id: 'single', kind: 'single', pane: { id: 'p3', documentId: 'a' } }
  assert.deepEqual(findDocumentView([split, single], 'split', 'a'), {
    viewId: 'split',
    paneId: 'p1'
  })
  assert.deepEqual(findDocumentView([split, single], null, 'a'), { viewId: 'single', paneId: 'p3' })
  assert.equal(findDocumentView([split, single], null, 'missing'), null)
})

test('every supported layout retains its document and creates only the required empty slots', () => {
  let sequence = 0
  const single = { id: 'single', kind: 'single', pane: { id: 'original', documentId: 'a' } }
  for (const [layout, count] of [
    ['columns-2', 2],
    ['columns-3', 3],
    ['rows-2', 2],
    ['rows-3', 3],
    ['grid-2x2', 4]
  ]) {
    const result = changeViewLayout(single, layout, () => `new-${sequence++}`)
    assert.equal(result.view.panes.length, count)
    assert.equal(result.view.panes[0].id, 'original')
    assert.equal(result.view.panes.filter((pane) => pane.documentId === null).length, count - 1)
    assert.deepEqual(result.displaced, [])
    assert.equal(changeViewLayout(result.view, layout, () => 'unused').view, result.view)
  }
})
