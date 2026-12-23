// Workspace metadata (R04/E04): merge rules and the main-process queue that
// keeps concurrent windows from overwriting each other's updates.

import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readdir, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadTs } from '../lib/loadTs.mjs'

const meta = await loadTs('src/shared/workspaceMetadata.ts')
const manager = await loadTs('src/main/maek/maekManager.ts')

async function withWorkspace(run) {
  const dir = await mkdtemp(join(tmpdir(), 'maek-meta-'))
  try {
    await run(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test('recent-file ops: open counts and caps, remove and clear', () => {
  let data = meta.applyRecentFileOps(null, [
    { type: 'open', fileId: '/w/a.md', at: 10 },
    { type: 'open', fileId: '/w/a.md', at: 5 },
    { type: 'open', fileId: '/w/b.md', at: 7 }
  ])
  assert.deepEqual(data.entries['/w/a.md'], { lastOpenedAt: 10, openCount: 2 })
  data = meta.applyRecentFileOps(data, [{ type: 'remove', fileIds: ['/w/b.md'] }])
  assert.deepEqual(Object.keys(data.entries), ['/w/a.md'])
  const many = Array.from({ length: 80 }, (_, i) => ({ type: 'open', fileId: '/w/a.md', at: i }))
  assert.equal(
    meta.applyRecentFileOps(data, many).entries['/w/a.md'].openCount,
    meta.RECENT_OPEN_COUNT_CAP
  )
  assert.deepEqual(meta.applyRecentFileOps(data, [{ type: 'clear' }]).entries, {})
})

test('two windows recording opens at the same time keep both', async () => {
  await withWorkspace(async (ws) => {
    await Promise.all([
      manager.applyRecentFilesOps(ws, [{ type: 'open', fileId: `${ws}/a.md`, at: 1 }]),
      manager.applyRecentFilesOps(ws, [{ type: 'open', fileId: `${ws}/b.md`, at: 2 }]),
      manager.applyRecentFilesOps(ws, [{ type: 'open', fileId: `${ws}/a.md`, at: 3 }])
    ])
    const stored = await manager.loadRecentFiles(ws)
    assert.deepEqual(Object.keys(stored.entries).sort(), [`${ws}/a.md`, `${ws}/b.md`])
    assert.equal(stored.entries[`${ws}/a.md`].openCount, 2)
  })
})

test('collapsed-heading patches merge per note; empty lists forget the note', () => {
  let data = meta.applyCollapsedHeadingsPatch(null, { 'a.md': ['h1'], 'b.md': ['x'] })
  data = meta.applyCollapsedHeadingsPatch(data, { 'a.md': ['h1', 'h2'], 'b.md': [] })
  assert.deepEqual(data.collapsedHeadings, { 'a.md': ['h1', 'h2'] })
  assert.equal(meta.parseEditorState({ version: 99, collapsedHeadings: {} }), null)
  assert.deepEqual(
    meta.parseEditorState({ version: 1, collapsedHeadings: { 'a.md': ['k'], bad: [1], empty: [] } })
      .collapsedHeadings,
    { 'a.md': ['k'] }
  )
})

test('editor-state patches from several windows are all kept', async () => {
  await withWorkspace(async (ws) => {
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        manager.patchEditorState(ws, { [`n${i}.md`]: [`k${i}`] })
      )
    )
    const state = await manager.loadEditorState(ws)
    assert.equal(Object.keys(state.collapsedHeadings).length, 20)
    // Closing a note in one window must not affect another note.
    await manager.patchEditorState(ws, { 'n0.md': null })
    const after = await manager.loadEditorState(ws)
    assert.equal(after.collapsedHeadings['n0.md'], undefined)
    assert.deepEqual(after.collapsedHeadings['n1.md'], ['k1'])
  })
})

test('metadata files are replaced atomically and leave no temp files', async () => {
  await withWorkspace(async (ws) => {
    await mkdir(join(ws, '.maek'))
    await writeFile(join(ws, '.maek', 'tabs.json'), '{"version":4,"tabs":[]}')
    const writes = Array.from({ length: 10 }, (_, i) =>
      manager.saveTabSession(ws, {
        version: 4,
        activeTabId: null,
        tabs: [{ id: `t${i}`, name: `t${i}`, parentName: '', isEphemeral: false }]
      })
    )
    await Promise.all(writes)
    const parsed = JSON.parse(await readFile(join(ws, '.maek', 'tabs.json'), 'utf8'))
    assert.equal(parsed.tabs.length, 1)
    assert.deepEqual((await readdir(join(ws, '.maek'))).sort(), [
      'tabs.json',
      'tabs.json.pre-v7.bak'
    ])
  })
})

test('a corrupt editor-state file is treated as empty, then rewritten valid', async () => {
  await withWorkspace(async (ws) => {
    await mkdir(join(ws, '.maek'))
    await writeFile(join(ws, '.maek', 'editor-state.json'), '{"version":1,"collapsed')
    assert.equal(await manager.loadEditorState(ws), null)
    await manager.patchEditorState(ws, { 'a.md': ['k'] })
    assert.deepEqual((await manager.loadEditorState(ws)).collapsedHeadings, { 'a.md': ['k'] })
  })
})
