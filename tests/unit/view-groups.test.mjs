import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'

const { changeViewLayout } = await loadTs('src/renderer/features/editor/utils/viewGroups.ts')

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
