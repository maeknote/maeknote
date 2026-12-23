import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'
const { parseTabSession } = await loadTs('src/shared/tabSession.ts')
const tabs = ['a', 'b', 'c'].map((id) => ({ id, name: id, parentName: '', isEphemeral: false }))
test('legacy migration preserves hidden documents and intentional empty slots', () => {
  for (const version of [1, 2, 3, 4, 5]) {
    const migrated = parseTabSession({
      version,
      tabs,
      activeTabId: 'a',
      editorSplit: {
        layout: 'columns-2',
        activePaneId: 'left',
        panes: [
          { id: 'left', activeTabId: 'a', tabIds: ['a', 'b'] },
          { id: 'right', activeTabId: null, tabIds: [] }
        ]
      }
    })
    assert.equal(migrated.version, 7)
    assert.equal(migrated.viewGroups[0].tree.direction, 'row')
    assert.equal(migrated.viewGroups[0].tree.children.length, 2)
    assert.equal(migrated.viewGroups[0].panes[1].activeTabId, null)
    assert.deepEqual(
      new Set(migrated.viewGroups.flatMap((view) => view.panes.flatMap((pane) => pane.tabIds))),
      new Set(['a', 'b', 'c'])
    )
    assert.deepEqual(parseTabSession(migrated), migrated)
  }
})
test('unsupported and corrupt inputs are not silently replaced by empty sessions', () => {
  assert.equal(parseTabSession({ version: 8, tabs }), null)
  assert.equal(parseTabSession({ version: 6, tabs: 'broken' }), null)
  assert.deepEqual(parseTabSession({ version: 6, tabs: [] }).viewGroups, [])
})
