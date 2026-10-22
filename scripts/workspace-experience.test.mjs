import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { loadTs } from './lib/loadTs.mjs'

const { copyIntoDirectory } = await loadTs('src/main/fs/copyIntoDirectory.ts')
const { readDirectoryIndexed, directoryIndexMetrics } = await loadTs(
  'src/main/fs/directoryIndex.ts'
)
const { applyChanges } = await loadTs('src/renderer/features/explorer/utils/surgicalUpdate.ts')
const { zoomAt, parseLayout, serializeLayout } = await loadTs(
  'src/renderer/features/design-studio/model/canvas.ts'
)

async function fixture(run) {
  const root = await mkdtemp(join(tmpdir(), 'maek-workspace-experience-'))
  try {
    await run(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test('native import keeps nested relative paths, empty folders and conflicting roots', async () =>
  fixture(async (root) => {
    const source = join(root, 'source.v1')
    const destination = join(root, 'workspace')
    await mkdir(join(source, 'nested', 'empty'), { recursive: true })
    await writeFile(join(source, 'nested', 'note.txt'), 'original\r\n')
    await mkdir(destination)
    const first = await copyIntoDirectory(source, destination, false)
    const second = await copyIntoDirectory(source, destination, false)
    assert.equal(first, join(destination, 'source.v1'))
    assert.equal(second, join(destination, 'source.v1 2'))
    assert.equal(await readFile(join(second, 'nested', 'note.txt'), 'utf8'), 'original\r\n')
    assert.deepEqual(await readdir(join(second, 'nested', 'empty')), [])
    await assert.rejects(copyIntoDirectory(source, join(source, 'nested'), false), /itself/)
  }))

test('concurrent duplicate reserves distinct names and preserves clipboard-independent source bytes', async () =>
  fixture(async (root) => {
    const file = join(root, 'note.md')
    await writeFile(file, '\uFEFF---\r\na: 1\r\n---\r\nbody\r\n')
    const targets = await Promise.all(
      Array.from({ length: 4 }, () => copyIntoDirectory(file, root, true))
    )
    assert.equal(new Set(targets).size, 4)
    assert.equal(targets[0], join(root, 'note copy.md'))
    assert.deepEqual(await readFile(file), await readFile(targets[3]))
  }))

test('directory listings are shared, content-only change reuses listings, structural change invalidates', async () =>
  fixture(async (root) => {
    await writeFile(join(root, 'a.md'), 'a')
    const first = await readDirectoryIndexed(root)
    const before = directoryIndexMetrics()
    await writeFile(join(root, 'a.md'), 'changed body')
    assert.equal(await readDirectoryIndexed(root), first)
    assert.equal(directoryIndexMetrics().reads, before.reads)
    await writeFile(join(root, 'b.md'), 'b')
    const changed = await readDirectoryIndexed(root)
    assert.notEqual(changed, first)
    assert.deepEqual(changed.map((entry) => entry.name).sort(), ['a.md', 'b.md'])
    assert.ok(directoryIndexMetrics().hits > before.hits)
  }))

test('content-only and idempotent batches keep the immutable tree identity', () => {
  const files = [{ id: '/w/a.md', name: 'a.md', parent: null, isDir: false }]
  assert.equal(applyChanges(files, { changes: [{ op: 'change', path: '/w/a.md' }] }).files, files)
  assert.equal(
    applyChanges(files, { changes: [{ op: 'add', node: { ...files[0] } }] }).files,
    files
  )
  const added = applyChanges(files, {
    changes: [{ op: 'add', node: { id: '/w/b.md', name: 'b.md', parent: null, isDir: false } }]
  }).files
  assert.equal(added[0], files[0])
  assert.equal(added.length, 2)
})

test('canvas pointer zoom keeps its world anchor; malformed storage is bounded', () => {
  const camera = { x: 32, y: -50, scale: 1.25 }
  const point = { x: 250, y: 120 }
  const zoom = zoomAt(camera, 2, point)
  assert.equal((point.x - camera.x) / camera.scale, (point.x - zoom.x) / zoom.scale)
  assert.equal((point.y - camera.y) / camera.scale, (point.y - zoom.y) / zoom.scale)
  assert.deepEqual(parseLayout('invalid', 'gallery', []), { camera: null, positions: {} })
  const serialized = serializeLayout('experiments', camera, { note: { x: 10, y: 20 } })
  assert.deepEqual(parseLayout(serialized, 'experiments', ['note']).positions.note, {
    x: 10,
    y: 20
  })
  assert.deepEqual(parseLayout(serialized, 'gallery', ['note']).positions, {})
})

// Use the production tab store and the existing isolated spreadsheet adapter.
globalThis.window = { api: {} }
const { useTabStore, splitFrontmatter } = await loadTs('scripts/fixtures/save-pipeline/entry.ts', {
  alias: {
    '@shared': resolve('src/shared'),
    '@renderer/features/spreadsheet': resolve('scripts/fixtures/save-pipeline/spreadsheetStub.ts'),
    '@renderer': resolve('src/renderer')
  }
})
function populate() {
  useTabStore.getState().closeAllTabs()
  for (const name of ['a.md', 'b.md', 'c.md', 'd.md']) {
    useTabStore.getState().openTab(
      `/w/${name}`,
      name,
      'w',
      {
        ...splitFrontmatter('body'),
        viewKind: 'editor',
        previewFormat: null,
        diskFileContent: 'body',
        diskBaseline: null
      },
      false
    )
  }
}

test('all split layouts restore as independent view groups, share sessions and preserve ratios', () => {
  populate()
  const layouts = ['single', 'columns-2', 'columns-3', 'rows-2', 'rows-3', 'grid-2x2']
  for (const [index, layout] of layouts.entries()) {
    useTabStore.setState({ activeViewGroupId: `view-${index}` })
    useTabStore.getState().setSplitLayout(layout)
    useTabStore.getState().updateSplitSizes(layout, [40, 60])
    useTabStore.getState().saveViewGroup()
  }
  const sessions = useTabStore.getState().tabs.map((tab) => tab.sessionId)
  for (const [index, layout] of layouts.entries()) {
    useTabStore.getState().activateViewGroup(`view-${index}`)
    assert.equal(useTabStore.getState().splitLayout, layout)
    assert.deepEqual(useTabStore.getState().splitSizes[layout], [40, 60])
    assert.deepEqual(
      useTabStore.getState().tabs.map((tab) => tab.sessionId),
      sessions
    )
  }
  const snapshot = useTabStore.getState().getSessionSnapshot()
  assert.equal(snapshot.viewGroups.length, 6)
  useTabStore
    .getState()
    .restoreViewGroups(JSON.parse(JSON.stringify(snapshot.viewGroups)), 'view-5')
  assert.equal(useTabStore.getState().splitPanes.length, 4)
  assert.equal(useTabStore.getState().splitLayout, 'grid-2x2')
})

test('closing a group retains documents; rename and file close update every group', () => {
  useTabStore.getState().rebasePaths('/w', '/renamed')
  for (const group of useTabStore.getState().viewGroups)
    for (const pane of group.panes) assert.ok(pane.tabIds.every((id) => id.startsWith('/renamed/')))
  useTabStore.getState().closeViewGroup('view-5')
  assert.equal(useTabStore.getState().tabs.length, 4)
  useTabStore.getState().closeTab('/renamed/a.md')
  assert.ok(
    useTabStore
      .getState()
      .viewGroups.every((group) =>
        group.panes.every((pane) => !pane.tabIds.includes('/renamed/a.md'))
      )
  )
  assert.equal(
    useTabStore
      .getState()
      .getSessionSnapshot()
      .viewGroups.some((group) => group.id === 'view-5'),
    false
  )
})

const explorer = await loadTs('scripts/fixtures/workspace-experience/entry.ts', {
  alias: { '@shared': resolve('src/shared'), '@renderer': resolve('src/renderer') }
})
test('reveal expands database ancestors, keeps settings projection and guides hidden paths', () => {
  const { useWorkspaceStore, useBrowseAsFolderStore, useExplorerSettingsStore, revealInTree } =
    explorer
  useExplorerSettingsStore.setState({ loaded: false, showHiddenFiles: false })
  const raw = [
    { id: '/w/db', name: 'db', isDir: true, parent: null },
    { id: '/w/db/nested', name: 'nested', isDir: true, parent: '/w/db' },
    { id: '/w/db/nested/a.md', name: 'a.md', isDir: false, parent: '/w/db/nested' },
    {
      id: '/w/.maek',
      name: '.maek',
      isDir: true,
      parent: null,
      isWorkspaceSettings: true,
      workspaceSettingsKind: 'maek'
    }
  ]
  useWorkspaceStore.getState().setWorkspace({ rootPath: '/w', rootName: 'w', files: raw })
  useWorkspaceStore.getState().setDatabases([{ id: 'db', folderPath: 'db' }])
  assert.equal(
    useWorkspaceStore.getState().files.some((file) => file.id === '/w/db/nested/a.md'),
    false
  )
  assert.equal(revealInTree('/w/db/nested/a.md'), null)
  assert.equal(useWorkspaceStore.getState().focusNodeId, '/w/db/nested/a.md')
  assert.equal(useBrowseAsFolderStore.getState().isBrowsing('/w/db'), true)
  assert.equal(
    useWorkspaceStore.getState().files.some((file) => file.id === '/w/db/nested/a.md'),
    true
  )
  assert.match(revealInTree('/w/.hidden/a.md'), /Show hidden files/)
  assert.equal(revealInTree('/w/.maek'), null)
  assert.match(revealInTree('/outside/a.md'), /outside the workspace/)
})

test('content changes preserve search projection/index; structure batches update search and database discovery together', () => {
  const { useWorkspaceStore, getSearchableFilesSnapshot, getTreeIndex, getWorkspaceSearchIndex } =
    explorer
  const before = useWorkspaceStore.getState()
  const projection = getSearchableFilesSnapshot()
  const index = getWorkspaceSearchIndex(projection, '/w')
  useWorkspaceStore.getState().applyFileChanges({
    rootPath: '/w',
    seq: 1,
    changes: [{ op: 'change', path: '/w/db/nested/a.md' }]
  })
  assert.equal(useWorkspaceStore.getState().files, before.files)
  assert.equal(getSearchableFilesSnapshot(), projection)
  assert.equal(getWorkspaceSearchIndex(getSearchableFilesSnapshot(), '/w'), index)
  useWorkspaceStore.getState().applyFileChanges({
    rootPath: '/w',
    seq: 2,
    changes: [
      {
        op: 'add',
        node: { id: '/w/db/nested/new.md', name: 'new.md', parent: '/w/db/nested', isDir: false }
      }
    ]
  })
  const next = getSearchableFilesSnapshot()
  assert.ok(getTreeIndex(next).has('/w/db/nested/new.md'))
  assert.equal(getTreeIndex(next).get('/w/db').isDatabase, true)
  assert.notEqual(getWorkspaceSearchIndex(next, '/w'), index)
})

test('legacy split migration preserves composition and corrupt group metadata is bounded', () => {
  populate()
  useTabStore.getState().setEditorSplitState({
    layout: 'rows-3',
    activePaneId: 'p2',
    panes: [
      { id: 'p1', tabIds: ['/w/a.md'], activeTabId: '/w/a.md' },
      { id: 'p2', tabIds: ['/w/b.md'], activeTabId: '/w/b.md' },
      { id: 'p3', tabIds: ['/w/c.md', '/w/d.md'], activeTabId: '/w/c.md' }
    ]
  })
  useTabStore.getState().restoreViewGroups(undefined)
  assert.equal(useTabStore.getState().splitLayout, 'rows-3')
  assert.equal(useTabStore.getState().activePaneId, 'p2')
  const snapshot = useTabStore.getState().getSessionSnapshot()
  const group = snapshot.viewGroups[0]
  useTabStore
    .getState()
    .restoreViewGroups([{ ...group, sizes: { 'rows-3': [null, -2] } }, { ...group }], group.id)
  assert.equal(useTabStore.getState().viewGroups.length, 1)
  assert.deepEqual(useTabStore.getState().splitSizes, {})
  useTabStore.getState().restoreViewGroups({ invalid: true })
  assert.equal(useTabStore.getState().viewGroups.length, 0)
})
