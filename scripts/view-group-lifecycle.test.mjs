import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { loadTs } from './lib/loadTs.mjs'
const { useTabStore, splitFrontmatter, closeView } = await loadTs(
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
  useTabStore.getState().updateSplitSizes('rows-3', [20, 30, 50])
  useTabStore.getState().activateViewGroup(first)
  assert.equal(useTabStore.getState().splitLayout, 'columns-2')
  useTabStore.getState().activateViewGroup(third)
  assert.deepEqual(useTabStore.getState().splitSizes['rows-3'], [20, 30, 50])
  assert.equal(await closeView(first), true)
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
  assert.equal(await closeView(viewId), false)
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

test('closing a view preserves a session still owned by a popup', async () => {
  useTabStore.getState().closeAllTabs({ preserveInHistory: false })
  open('popup.md')
  const state = useTabStore.getState()
  const tab = state.tabs[0]
  state.retainPopupSession(tab.sessionId)
  assert.equal(await closeView(state.activeViewGroupId), true)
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
  assert.equal(await closeView(useTabStore.getState().activeViewGroupId), true)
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
