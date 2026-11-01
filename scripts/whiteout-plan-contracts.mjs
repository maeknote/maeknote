// Regression guard for read-only transitions, plus watch/SheetJS policy counterexamples.
// No real workspace or file is written. The tab/save code is real; disk IPC is fake.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import * as XLSX from 'xlsx'
import { loadTs } from './lib/loadTs.mjs'

const alias = {
  '@renderer/features/spreadsheet': resolve('scripts/fixtures/save-pipeline/spreadsheetStub.ts'),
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
  'scripts/fixtures/save-pipeline/entry.ts',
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

const path = '/fixture/note.md'
useTabStore
  .getState()
  .openTab(
    path,
    'note.md',
    'fixture',
    splitFrontmatter('original\n', baseline('original\n')),
    false
  )
useTabStore.getState().updateBodyContent(path, 'draft')
const sessionId = useTabStore.getState().tabs[0].sessionId
useTabStore.getState().setTabSaveState(sessionId, { status: 'conflict', conflict: 'changed' })
useTabStore.getState().rebaseSaved(path, 'normalized draft')
const remounted = useTabStore.getState().tabs[0]
assert.equal(remounted.savedBodyContent, 'original\n')
assert.equal(remounted.saveState.status, 'conflict')
assert.equal(isTabDirty(remounted), true)

// A non-editable result must never discard a dirty draft or make a partial save possible.
useTabStore
  .getState()
  .reloadContent(path, { ...createPreviewTabOpenPayload('text'), bodyContent: 'PREFIX ONLY' })
const afterReload = useTabStore.getState().tabs[0]
assert.equal(afterReload.viewKind, 'editor')
assert.equal(isEditableMarkdownTab(afterReload), true)
assert.equal(afterReload.bodyContent, 'normalized draft')
assert.equal(await saveTabSession(sessionId), 'conflict')
assert.equal(writes.length, 0)

const dependencyPaths = Array.from({ length: 1000 }, (_, i) => `/fixture/assets/${i}.png`)
const policy = buildWatchPolicy(
  '/fixture',
  { fileCount: 6000, directoryCount: 0 },
  {
    openFilePaths: [...dependencyPaths, '/external/shared.png'],
    databaseFolderPaths: [],
    expandedFolderPaths: []
  }
)
assert.equal(policy.roots.length, 1001)
assert.equal(policy.scope.openFilePaths.includes('/external/shared.png'), false)
assert.equal(isHiddenWorkspacePath('/fixture', '/fixture/.maek-assets/image.png'), true)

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

console.log(
  JSON.stringify(
    {
      committedDraftRemount: { savedBaselinePreserved: true, conflictPreserved: true, dirty: true },
      naiveReadOnlyReload: {
        remainsEditable: true,
        simulatedSaveOutcome: 'conflict',
        preservedDraft: true,
        actualFileWrites: 0
      },
      imageWatchExpansion: {
        inputDependencies: 1000,
        watchRoots: policy.roots.length,
        externalPathKept: false,
        assetHiddenByDefault: true
      },
      boundedSheet: {
        names: bounded.SheetNames,
        loaded: Object.keys(bounded.Sheets),
        ref: bounded.Sheets.Data['!ref'],
        fullref: bounded.Sheets.Data['!fullref'],
        tailLoaded: false
      }
    },
    null,
    2
  )
)
