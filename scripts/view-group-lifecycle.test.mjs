import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { loadTs } from './lib/loadTs.mjs'
const { useTabStore, splitFrontmatter, closeView, registerEditBuffer } = await loadTs(
  'scripts/fixtures/save-pipeline/entry.ts',
  {
    alias: {
      '@renderer/features/spreadsheet': resolve(
        'scripts/fixtures/save-pipeline/spreadsheetStub.ts'
      ),
      '@renderer': resolve('src/renderer')
    }
  }
)
function open(id) {
  const { bodyContent, frontmatter } = splitFrontmatter('hello')
  useTabStore.getState().openTab(
    id,
    id,
    '',
    {
      viewKind: 'editor',
      previewFormat: null,
      bodyContent,
      frontmatter,
      diskFileContent: 'hello',
      diskBaseline: null
    },
    false
  )
}
test('independent singles and splits share documents and preserve layout on activation', async () => {
  open('a.md')
  const first = useTabStore.getState().activeViewGroupId
  useTabStore.getState().setSplitLayout('columns-2')
  const secondPane = useTabStore.getState().splitPanes[1].id
  open('b.md')
  const single = useTabStore.getState().activeViewGroupId
  assert.notEqual(single, first)
  useTabStore.getState().activateViewGroup(first)
  useTabStore.getState().openInPane(secondPane, 'b.md')
  assert.deepEqual(
    useTabStore.getState().splitPanes.map((pane) => pane.activeTabId),
    ['a.md', 'b.md']
  )
  useTabStore.getState().setActivePane(useTabStore.getState().splitPanes[0].id)
  useTabStore.getState().createSplitView('rows-3')
  const third = useTabStore.getState().activeViewGroupId
  useTabStore.getState().updateSplitSizes(useTabStore.getState().splitTree.id, [20, 30, 50])
  useTabStore.getState().activateViewGroup(first)
  assert.equal(useTabStore.getState().splitLayout, 'columns-2')
  useTabStore.getState().activateViewGroup(third)
  assert.deepEqual(useTabStore.getState().splitTree.sizes, [20, 30, 50])
  assert.deepEqual(await closeView(first), { status: 'closed' })
  assert.equal(useTabStore.getState().tabs.length, 2)
  assert.equal(useTabStore.getState().viewGroups.length, 2)
  assert.equal(useTabStore.getState().reopenLastClosedTab(), true)
  assert.equal(useTabStore.getState().viewGroups.length, 3)
})

test('a failed last-reference save leaves the entire split open', async () => {
  useTabStore.getState().closeAllTabs({ preserveInHistory: false })
  open('one.md')
  const viewId = useTabStore.getState().activeViewGroupId
  useTabStore.getState().setSplitLayout('columns-2')
  open('two.md')
  const extraSingle = useTabStore.getState().activeViewGroupId
  useTabStore.getState().activateViewGroup(viewId)
  useTabStore.getState().openInPane(useTabStore.getState().splitPanes[1].id, 'two.md')
  await closeView(extraSingle)
  useTabStore.getState().updateBodyContent('one.md', 'changed one')
  useTabStore.getState().updateBodyContent('two.md', 'changed two')
  globalThis.window = {
    api: {
      writeFile: async (path) =>
        path === 'one.md'
          ? { success: false, code: 'PERMISSION', error: 'Read only' }
          : { success: true, baseline: { hash: 'written', mtimeMs: 1, size: 11 } }
    }
  }
  assert.deepEqual(await closeView(viewId), { status: 'failed', reason: 'error' })
  assert.equal(
    useTabStore.getState().viewGroups.some((view) => view.id === viewId),
    true
  )
  assert.equal(useTabStore.getState().tabs.length, 2)
  assert.equal(
    useTabStore.getState().tabs.find((tab) => tab.id === 'one.md').bodyContent,
    'changed one'
  )
})

test('a deleted clean view closes without confirmation or recreating the file', async () => {
  useTabStore.getState().closeAllTabs({ preserveInHistory: false })
  open('deleted.md')
  const state = useTabStore.getState()
  const tab = state.tabs[0]
  state.setTabSaveState(tab.sessionId, {
    status: 'conflict',
    conflict: 'deleted',
    message: 'File deleted'
  })
  globalThis.window = {
    confirm: () => assert.fail('A clean deleted tab needs no confirmation'),
    api: { writeFile: () => assert.fail('Closing must not recreate a deleted file') }
  }

  assert.deepEqual(await closeView(state.activeViewGroupId), { status: 'closed' })
  assert.equal(useTabStore.getState().viewGroups.length, 0)
  assert.equal(useTabStore.getState().tabs.length, 0)
})

test('a deleted view flushes pending edits and closes only after discard confirmation', async () => {
  useTabStore.getState().closeAllTabs({ preserveInHistory: false })
  open('deleted.md')
  const state = useTabStore.getState()
  const tab = state.tabs[0]
  state.setTabSaveState(tab.sessionId, {
    status: 'conflict',
    conflict: 'deleted',
    message: 'File deleted'
  })
  let pending = true
  let discarded = false
  const unregister = registerEditBuffer(tab.sessionId, {
    hasPending: () => pending,
    flush: () => {
      useTabStore.getState().updateBodyContent(tab.id, 'pending edit')
      pending = false
    },
    discard: () => {
      discarded = true
    }
  })
  let confirmDiscard = false
  const confirmations = []
  globalThis.window = {
    confirm: (message) => {
      confirmations.push(message)
      return confirmDiscard
    },
    api: { writeFile: () => assert.fail('Closing must not recreate a deleted file') }
  }
  try {
    assert.deepEqual(await closeView(state.activeViewGroupId), { status: 'cancelled' })
    assert.deepEqual(confirmations, ['Close without saving your edits?'])
    assert.equal(useTabStore.getState().tabs[0].bodyContent, 'pending edit')
    assert.equal(discarded, false)

    confirmDiscard = true
    assert.deepEqual(await closeView(state.activeViewGroupId), { status: 'closed' })
    assert.equal(discarded, true)
    assert.equal(useTabStore.getState().viewGroups.length, 0)
    assert.equal(useTabStore.getState().tabs.length, 0)
    assert.equal(useTabStore.getState().reopenLastClosedTab(), true)
    assert.equal(useTabStore.getState().tabs[0].bodyContent, 'pending edit')
  } finally {
    unregister()
  }
})

test('closing a split allows deleted drafts but still blocks other save conflicts', async () => {
  for (const conflict of ['deleted', 'changed']) {
    useTabStore.getState().closeAllTabs({ preserveInHistory: false })
    open('conflict.md')
    const viewId = useTabStore.getState().activeViewGroupId
    useTabStore.getState().setSplitLayout('columns-2')
    open('live.md')
    const extraSingle = useTabStore.getState().activeViewGroupId
    useTabStore.getState().activateViewGroup(viewId)
    useTabStore.getState().openInPane(useTabStore.getState().splitPanes[1].id, 'live.md')
    await closeView(extraSingle)
    const state = useTabStore.getState()
    const tab = state.tabs.find((item) => item.id === 'conflict.md')
    state.updateBodyContent('conflict.md', 'kept in history')
    state.updateBodyContent('live.md', 'saved on close')
    state.setTabSaveState(tab.sessionId, { status: 'conflict', conflict, message: 'Conflict' })
    const writes = []
    let confirmations = 0
    globalThis.window = {
      confirm: () => {
        confirmations++
        return true
      },
      api: {
        writeFile: async (path, content) => {
          writes.push([path, content])
          return { success: true, baseline: { hash: 'written', mtimeMs: 1, size: content.length } }
        }
      }
    }

    assert.deepEqual(
      await closeView(viewId),
      conflict === 'deleted' ? { status: 'closed' } : { status: 'failed', reason: 'conflict' }
    )
    assert.deepEqual(writes, [['live.md', 'saved on close']])
    assert.equal(confirmations, conflict === 'deleted' ? 1 : 0)
    assert.equal(useTabStore.getState().viewGroups.length, conflict === 'deleted' ? 0 : 1)
    if (conflict === 'changed') {
      assert.equal(
        useTabStore.getState().tabs.find((item) => item.id === tab.id).bodyContent,
        'kept in history'
      )
    }
  }
})

test('closing a view preserves a session still owned by a popup', async () => {
  useTabStore.getState().closeAllTabs({ preserveInHistory: false })
  open('popup.md')
  const state = useTabStore.getState()
  const tab = state.tabs[0]
  state.retainPopupSession(tab.sessionId)
  assert.deepEqual(await closeView(state.activeViewGroupId), { status: 'closed' })
  assert.equal(useTabStore.getState().viewGroups.length, 0)
  assert.equal(useTabStore.getState().tabs[0].sessionId, tab.sessionId)
  useTabStore.getState().releasePopupSession(tab.sessionId)
  assert.equal(useTabStore.getState().tabs.length, 0)
})

test('a preview last reference closes without invoking the markdown writer', async () => {
  useTabStore.getState().closeAllTabs({ preserveInHistory: false })
  const { frontmatter } = splitFrontmatter('')
  useTabStore.getState().openTab(
    'paper.pdf',
    'paper.pdf',
    '',
    {
      viewKind: 'preview',
      previewFormat: 'pdf',
      bodyContent: '',
      frontmatter,
      diskFileContent: '',
      diskBaseline: null
    },
    false
  )
  assert.deepEqual(await closeView(useTabStore.getState().activeViewGroupId), { status: 'closed' })
  assert.equal(useTabStore.getState().viewGroups.length, 0)
})

test('pane-targeted open does not create a stray single and groups use view IDs', () => {
  useTabStore.getState().closeAllTabs({ preserveInHistory: false })
  open('anchor.md')
  useTabStore.getState().setSplitLayout('columns-2')
  const state = useTabStore.getState()
  const { bodyContent, frontmatter } = splitFrontmatter('new document')
  state.openPayloadInPane(
    state.activeViewGroupId,
    state.splitPanes[1].id,
    'side.md',
    'side.md',
    '',
    {
      viewKind: 'editor',
      previewFormat: null,
      bodyContent,
      frontmatter,
      diskFileContent: 'new document',
      diskBaseline: null
    }
  )
  assert.equal(useTabStore.getState().viewGroups.length, 1)
  open('single.md')
  const ids = useTabStore.getState().viewGroups.map((view) => view.id)
  const groupId = useTabStore.getState().createTabGroup(ids)
  assert.deepEqual(
    useTabStore.getState().tabGroups.find((group) => group.id === groupId).tabIds,
    ids
  )
  useTabStore.getState().toggleTabGroupCollapsed(groupId)
  useTabStore.getState().activateViewGroup(ids[0])
  assert.equal(useTabStore.getState().tabGroups[0].collapsed, false)
  useTabStore.getState().moveTabToBarPosition(ids[1], 0)
  assert.equal(useTabStore.getState().viewGroups[0].id, ids[1])
})

test('atomic pane relocation preserves dirty markdown, conflicts, popup refs and sizes', () => {
  useTabStore.getState().closeAllTabs({ preserveInHistory: false })
  open('draft.md')
  useTabStore.getState().setSplitLayout('columns-3')
  const viewId = useTabStore.getState().activeViewGroupId
  open('other.md')
  useTabStore.getState().activateViewGroup(viewId)
  useTabStore.getState().openInPane(useTabStore.getState().splitPanes[1].id, 'other.md')
  useTabStore.getState().updateSplitSizes(useTabStore.getState().splitTree.id, [20, 30, 50])
  useTabStore.getState().updateBodyContent('draft.md', 'unsaved markdown')
  const draft = useTabStore.getState().tabs.find((tab) => tab.id === 'draft.md')
  useTabStore.getState().setTabSaveState(draft.sessionId, {
    status: 'conflict',
    conflict: 'modified',
    message: 'Disk changed'
  })
  useTabStore.getState().retainPopupSession(draft.sessionId)
  const before = useTabStore.getState()
  const view = before.viewGroups.find((view) => view.id === viewId)
  const [first, second, empty] = view.panes
  const row = (...panes) => ({
    ...view.tree,
    children: panes.map((pane) => ({ type: 'pane', paneId: pane.id }))
  })
  assert.equal(
    before.commitPaneDrop(view, {
      panes: view.panes,
      tree: row(second, first, empty),
      activePaneId: first.id
    }),
    true
  )
  let after = useTabStore.getState()
  assert.equal(
    after.tabs.find((tab) => tab.id === draft.id),
    before.tabs.find((tab) => tab.id === draft.id)
  )
  assert.equal(after.tabs.find((tab) => tab.id === draft.id).bodyContent, 'unsaved markdown')
  assert.equal(after.tabs.find((tab) => tab.id === draft.id).saveState.status, 'conflict')
  assert.equal(after.popupSessionRefs[draft.sessionId], 1)
  assert.deepEqual(after.splitTree.sizes, [20, 30, 50])
  assert.equal(after.activePaneId, first.id)
  assert.deepEqual(
    after.splitPanes.map((pane) => pane.id),
    [second.id, first.id, empty.id],
    'Panes follow tree order'
  )
  assert.equal(
    after.commitPaneDrop(view, { panes: view.panes, tree: view.tree, activePaneId: first.id }),
    false,
    'Stale transaction rejected'
  )
  const current = after.viewGroups.find((view) => view.id === viewId)
  assert.equal(
    after.commitPaneDrop(current, {
      panes: current.panes,
      tree: row(second, empty, first),
      activePaneId: first.id
    }),
    true
  )
  after = useTabStore.getState()
  assert.equal(after.splitPanes.length, 3)
  assert.equal(after.splitPanes[1].activeTabId, null)
  assert.equal(after.splitPanes[2].id, first.id)
  assert.equal(after.splitLayout, 'columns-3')
})

const docShape = (state) => {
  const view = state.viewGroups.find((item) => item.id === state.activeViewGroupId)
  const name = (tree) =>
    tree.type === 'pane'
      ? (view.panes.find((pane) => pane.id === tree.paneId).activeTabId ?? '∅')
      : `${tree.direction}(${tree.children.map(name).join(',')})`
  return name(view.tree)
}

test('a single tab moved into a split leaves the bar in one transaction; copy keeps it', () => {
  useTabStore.getState().closeAllTabs({ preserveInHistory: false })
  open('left.md')
  useTabStore.getState().setSplitLayout('columns-2')
  const splitId = useTabStore.getState().activeViewGroupId
  open('right.md')
  useTabStore.getState().activateViewGroup(splitId)
  useTabStore.getState().openInPane(useTabStore.getState().splitPanes[1].id, 'right.md')
  open('moved.md')
  const movedView = useTabStore.getState().activeViewGroupId
  const groupId = useTabStore.getState().createTabGroup([movedView])
  useTabStore.getState().activateViewGroup(splitId)
  let state = useTabStore.getState()
  let view = state.viewGroups.find((item) => item.id === splitId)
  const right = view.panes[1].id
  const tree = {
    type: 'split',
    id: view.tree.id,
    direction: 'row',
    sizes: view.tree.sizes,
    children: [
      { type: 'pane', paneId: view.panes[0].id },
      {
        type: 'split',
        id: 'split-new',
        direction: 'column',
        sizes: [50, 50],
        children: [
          { type: 'pane', paneId: right },
          { type: 'pane', paneId: 'new' }
        ]
      }
    ]
  }
  const document = state.tabs.find((tab) => tab.id === 'moved.md')
  const saves = []
  const stop = useTabStore.subscribe((next) => saves.push(next.viewGroups))
  assert.equal(
    state.commitPaneDrop(view, {
      panes: [...view.panes, { id: 'new', tabIds: ['moved.md'], activeTabId: 'moved.md' }],
      tree,
      activePaneId: 'new',
      document,
      removeViewId: movedView
    }),
    true
  )
  stop()
  assert.equal(saves.length, 1, 'One store update')
  state = useTabStore.getState()
  assert.equal(docShape(state), 'row(left.md,column(right.md,moved.md))')
  assert.equal(
    state.viewGroups.some((item) => item.id === movedView),
    false
  )
  assert.equal(
    state.tabGroups.some((group) => group.id === groupId),
    false,
    'Empty group removed'
  )
  assert.equal(state.recentlyClosedViews.length, 0, 'Moving is not closing')
  assert.equal(
    state.tabs.find((tab) => tab.id === 'moved.md'),
    document,
    'Same session, no reload'
  )
  assert.equal(state.activePaneId, 'new')

  open('kept.md')
  const keptView = useTabStore.getState().activeViewGroupId
  useTabStore.getState().activateViewGroup(splitId)
  state = useTabStore.getState()
  view = state.viewGroups.find((item) => item.id === splitId)
  assert.equal(
    state.commitPaneDrop(view, {
      panes: view.panes.map((pane) =>
        pane.id === 'new' ? { ...pane, tabIds: ['kept.md'], activeTabId: 'kept.md' } : pane
      ),
      tree: view.tree,
      activePaneId: 'new',
      document: state.tabs.find((tab) => tab.id === 'kept.md')
    }),
    true
  )
  state = useTabStore.getState()
  assert.equal(
    state.viewGroups.some((item) => item.id === keptView),
    true,
    'Copy keeps the tab'
  )
  assert.equal(
    state.viewGroups.some(
      (item) => item.panes.length === 1 && item.panes[0].activeTabId === 'moved.md'
    ),
    true,
    'Displaced note is kept as a single tab'
  )
})

test('Separate All splits in reading order; Separate Pane moves one note out', () => {
  useTabStore.getState().closeAllTabs({ preserveInHistory: false })
  for (const id of ['n1.md', 'n2.md', 'n3.md']) open(id)
  const [first] = useTabStore.getState().viewGroups.map((view) => view.id)
  useTabStore.getState().activateViewGroup(first)
  useTabStore.getState().setSplitLayout('columns-3')
  const panes = useTabStore.getState().splitPanes
  useTabStore.getState().openInPane(panes[1].id, 'n2.md')
  useTabStore.getState().openInPane(panes[2].id, 'n3.md')
  // Leave only the split by closing the singles of n2 and n3.
  let state = useTabStore.getState()
  for (const view of state.viewGroups.filter((item) => item.panes.length === 1))
    state.closeViewGroup(view.id)
  state = useTabStore.getState()
  assert.equal(state.viewGroups.length, 1)
  state.setActivePane(state.splitPanes[1].id)
  useTabStore.getState().separateView(first)
  state = useTabStore.getState()
  assert.deepEqual(
    state.viewGroups.map((view) => view.panes.map((pane) => pane.activeTabId)),
    [['n1.md'], ['n2.md'], ['n3.md']]
  )
  assert.equal(state.activeViewGroupId, first, 'Active note keeps the view ID')
  assert.equal(state.activeTabId, 'n2.md')

  useTabStore.getState().setSplitLayout('columns-2')
  const side = useTabStore.getState().splitPanes[1].id
  useTabStore.getState().openInPane(side, 'n1.md')
  const before = useTabStore.getState().viewGroups.length
  useTabStore.getState().separatePane(side)
  state = useTabStore.getState()
  assert.equal(state.activeViewGroupId, first, 'Stays on the split view')
  assert.equal(state.splitPanes.length, 1, 'One pane left becomes single')
  assert.equal(state.viewGroups.length, before, 'Existing single of n1 is reused')
})

test('taking a pane out keeps its tab next to the split in the same tab group', () => {
  useTabStore.getState().closeAllTabs({ preserveInHistory: false })
  for (const id of ['left.md', 'right.md', 'neighbor.md']) open(id)
  const [split, originalSingle, neighbor] = useTabStore.getState().viewGroups
  const groupId = useTabStore.getState().createTabGroup([split.id, neighbor.id])
  const sourceGroup = useTabStore.getState().tabGroups[0]
  const otherGroup = { ...sourceGroup, id: 'other', title: 'Other', tabIds: [originalSingle.id] }
  useTabStore.getState().setTabGroups([sourceGroup, otherGroup])
  const prepareSplit = () => {
    const state = useTabStore.getState()
    state.activateViewGroup(split.id)
    state.setSplitLayout('columns-2')
    const side = useTabStore.getState().splitPanes[1].id
    state.openInPane(side, 'right.md')
    return side
  }

  const firstSide = prepareSplit()
  useTabStore.getState().closeViewGroup(originalSingle.id)
  useTabStore.getState().separatePane(firstSide, split.id)
  let state = useTabStore.getState()
  const detached = state.viewGroups.find((view) => view.panes[0].activeTabId === 'right.md')
  assert.ok(detached)
  assert.deepEqual(state.tabGroups.find((group) => group.id === groupId).tabIds, [
    split.id,
    detached.id,
    neighbor.id
  ])
  assert.equal(state.activeViewGroupId, split.id)
  assert.equal(state.splitPanes.length, 1)

  useTabStore.getState().separatePane(prepareSplit())
  state = useTabStore.getState()
  assert.equal(state.viewGroups.length, 3, 'Reuses the single already in the same group')
  assert.deepEqual(state.tabGroups.find((group) => group.id === groupId).tabIds, [
    split.id,
    detached.id,
    neighbor.id
  ])

  state.setTabGroups([
    { ...sourceGroup, tabIds: [split.id] },
    { ...otherGroup, tabIds: [detached.id, neighbor.id] }
  ])
  useTabStore.getState().separatePane(prepareSplit())
  state = useTabStore.getState()
  assert.deepEqual(state.tabGroups.find((group) => group.id === groupId).tabIds, [
    split.id,
    detached.id
  ])
  assert.deepEqual(state.tabGroups.find((group) => group.id === otherGroup.id).tabIds, [
    neighbor.id
  ])
})

test('split actions act on one pane: Split into keeps other panes, Open to Side adds beside it', () => {
  useTabStore.getState().closeAllTabs({ preserveInHistory: false })
  for (const id of ['p1.md', 'p2.md']) open(id)
  const first = useTabStore.getState().viewGroups[0].id
  useTabStore.getState().activateViewGroup(first)
  useTabStore.getState().setSplitLayout('columns-2')
  let state = useTabStore.getState()
  const [left, right] = state.splitPanes.map((pane) => pane.id)
  state.openInPane(right, 'p2.md')
  state.updateSplitSizes(state.splitTree.id, [70, 30])

  // Two Columns on the right pane divides only its 30%: three columns, notes kept.
  useTabStore.getState().splitPaneInto(right, 'columns-2')
  state = useTabStore.getState()
  assert.equal(state.splitTree.direction, 'row')
  assert.deepEqual(
    state.splitTree.sizes.map((size) => Math.round(size)),
    [70, 15, 15]
  )
  assert.deepEqual(
    state.splitPanes.map((pane) => pane.activeTabId),
    ['p1.md', 'p2.md', null],
    'Existing notes stay; the new slot is empty'
  )
  assert.equal(state.activePaneId, right)

  // Two Rows on the left pane would make four; the grid would make six and is refused.
  useTabStore.getState().splitPaneInto(left, 'grid-2x2')
  assert.equal(useTabStore.getState().splitPanes.length, 3, 'Over the cap does nothing')
  useTabStore.getState().splitPaneInto(left, 'rows-2')
  state = useTabStore.getState()
  assert.equal(state.splitPanes.length, 4)
  assert.equal(state.splitTree.children[0].direction, 'column', 'Left pane is now stacked')
  assert.equal(useTabStore.getState().openPaneToSide(left), null, 'No room at four panes')

  // Open to Side on a single view puts an empty pane right of it.
  open('p3.md')
  const added = useTabStore.getState().openPaneToSide(useTabStore.getState().activePaneId)
  state = useTabStore.getState()
  assert.ok(added)
  assert.deepEqual(
    state.splitPanes.map((pane) => pane.id),
    [state.splitTree.children[0].paneId, added]
  )
  assert.deepEqual(
    state.splitPanes.map((pane) => pane.activeTabId),
    ['p3.md', null]
  )
})
