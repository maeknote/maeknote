// What an unsaved draft survives when its file changes on disk, plus two limits
// other modules rely on: the watch scope of open files and bounded SheetJS reads.
// No real workspace or file is written. The tab and save code is real; disk IPC is fake.
import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import * as XLSX from 'xlsx'
import { loadTs } from '../lib/loadTs.mjs'

const alias = {
  '@renderer/features/spreadsheet': resolve('tests/fixtures/save-pipeline/spreadsheetStub.ts'),
  '@renderer': resolve('src/renderer')
}
const writes = []
const baseline = (text) => ({ hash: `fixture:${text}`, size: text.length, mtimeMs: 0 })
globalThis.window = {
  api: {
    writeFile: async (path, content) => {
      writes.push({ path, content })
      return { success: true, baseline: baseline(content) }
    }
  }
}
const { useTabStore, splitFrontmatter, isTabDirty, saveTabSession } = await loadTs(
  'tests/fixtures/save-pipeline/entry.ts',
  { alias }
)
const { createPreviewTabOpenPayload } = await loadTs(
  'src/renderer/features/editor/utils/readFileView.ts',
  { alias }
)
const { isEditableMarkdownTab } = await loadTs(
  'src/renderer/features/editor/utils/frontmatter.ts',
  { alias }
)
const { buildWatchPolicy } = await loadTs('src/main/fs/watchPolicy.ts')
const { isHiddenWorkspacePath } = await loadTs('src/main/fs/explorerSettings.ts')

test('a dirty draft survives an editor remount and a read-only reload, and is never half saved', async () => {
  const path = '/fixture/note.md'
  const store = useTabStore.getState
  store().openTab(
    path,
    'note.md',
    'fixture',
    splitFrontmatter('original\n', baseline('original\n')),
    false
  )
  store().updateBodyContent(path, 'draft')
  const { sessionId } = store().tabs[0]
  store().setTabSaveState(sessionId, { status: 'conflict', conflict: 'changed' })
  store().rebaseSaved(path, 'normalized draft')
  const remounted = store().tabs[0]
  assert.equal(remounted.savedBodyContent, 'original\n')
  assert.equal(remounted.saveState.status, 'conflict')
  assert.equal(isTabDirty(remounted), true)

  store().reloadContent(path, {
    ...createPreviewTabOpenPayload('text'),
    bodyContent: 'PREFIX ONLY'
  })
  const reloaded = store().tabs[0]
  assert.equal(reloaded.viewKind, 'editor')
  assert.equal(isEditableMarkdownTab(reloaded), true)
  assert.equal(reloaded.bodyContent, 'normalized draft')
  assert.equal(await saveTabSession(sessionId), 'conflict')
  assert.equal(writes.length, 0)
})

test('the watch scope covers every open file inside the workspace and nothing outside it', () => {
  const images = Array.from({ length: 1000 }, (_, i) => `/fixture/assets/${i}.png`)
  const policy = buildWatchPolicy(
    '/fixture',
    { fileCount: 6000, directoryCount: 0 },
    {
      openFilePaths: [...images, '/external/shared.png'],
      databaseFolderPaths: [],
      expandedFolderPaths: []
    }
  )
  assert.equal(policy.roots.length, 1001)
  assert.equal(policy.scope.openFilePaths.includes('/external/shared.png'), false)
  assert.equal(isHiddenWorkspacePath('/fixture', '/fixture/.maek-assets/image.png'), true)
})

test('a bounded SheetJS read reports the full extent but loads one sheet only', () => {
  const book = XLSX.utils.book_new()
  const data = XLSX.utils.aoa_to_sheet([['first']])
  XLSX.utils.sheet_add_aoa(data, [['tail']], { origin: 'A1002' })
  XLSX.utils.book_append_sheet(book, data, 'Data')
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['other']]), 'Other')
  const bytes = XLSX.write(book, { type: 'array', bookType: 'xlsx' })
  const bounded = XLSX.read(bytes, { type: 'array', sheetRows: 1000, sheets: 'Data' })
  assert.equal(bounded.Sheets.Data['!ref'], 'A1')
  assert.equal(bounded.Sheets.Data['!fullref'], 'A1:A1002')
  assert.equal(bounded.Sheets.Data.A1002, undefined)
  assert.equal(bounded.SheetNames.includes('Other'), true)
  assert.equal(bounded.Sheets.Other, undefined)
})
