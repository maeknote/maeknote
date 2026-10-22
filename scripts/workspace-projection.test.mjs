import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { loadTs } from './lib/loadTs.mjs'

const { deriveVisibleFiles, deriveSearchableFiles, sortTreeNodes } = await loadTs(
  'src/renderer/features/explorer/utils/workspaceProjection.ts',
  { alias: { '@shared': resolve(process.cwd(), 'src/shared') } }
)

const ROOT = '/w'

function node(relative, isDir = false, extra = {}) {
  const id = `${ROOT}/${relative}`
  const parentPath = id.slice(0, id.lastIndexOf('/'))
  return {
    id,
    name: id.slice(id.lastIndexOf('/') + 1),
    parent: parentPath === ROOT ? null : parentPath,
    isDir,
    ...extra
  }
}

// ---------------------------------------------------------------------------
// Reference implementations: the exact logic that shipped before this change.
// The new code must agree with them on every input.
// ---------------------------------------------------------------------------

function referenceNodeTier(n) {
  if (n.isWorkspaceSettings) return 0
  if (!n.isDir) return 3
  return n.isDatabase || n.isMeeting ? 2 : 1
}

const SETTINGS_ORDER = { '.maek': 0, '.codex': 1, '.claude': 2 }

function referenceCompare(a, b) {
  const ta = referenceNodeTier(a)
  const tb = referenceNodeTier(b)
  if (ta !== tb) return ta - tb
  if (a.isWorkspaceSettings && b.isWorkspaceSettings) {
    const aOrder = SETTINGS_ORDER[a.name] ?? Number.MAX_SAFE_INTEGER
    const bOrder = SETTINGS_ORDER[b.name] ?? Number.MAX_SAFE_INTEGER
    if (aOrder !== bOrder) return aOrder - bOrder
  }
  return a.name.toLowerCase().localeCompare(b.name.toLowerCase())
}

/** The old prefix-scan collapse test, kept verbatim for comparison. */
function referenceHidden(nodeId, notePaths, browsing) {
  for (const p of notePaths) {
    if (nodeId === p) break
    if (nodeId.startsWith(`${p}/`) && !browsing.has(p)) return true
  }
  return false
}

// ---------------------------------------------------------------------------

test('sortTreeNodes matches the previous comparator exactly', () => {
  const nodes = [
    node('zebra.md'),
    node('Apple.md'),
    node('[bracket].md'),
    node('0511-sprint.md'),
    node('가나다.md'),
    node('하하.md'),
    node('folder-b', true),
    node('folder-a', true),
    node('.maek', true, { isWorkspaceSettings: true }),
    node('.codex', true, { isWorkspaceSettings: true }),
    node('.claude', true, { isWorkspaceSettings: true }),
    node('db', true, { isDatabase: true }),
    node('meeting', true, { isMeeting: true })
  ]

  const expected = nodes
    .slice()
    .sort(referenceCompare)
    .map((n) => n.id)
  const actual = sortTreeNodes(nodes).map((n) => n.id)
  assert.deepEqual(actual, expected)
})

test('sortTreeNodes keeps punctuation-weighted collation, not code-point order', () => {
  // A plain `<` comparison would put "0511" first. localeCompare does not, and
  // changing that would visibly reorder the user's tree.
  const nodes = [node('0511-sprint.md'), node('[bracket].md')]
  const sorted = sortTreeNodes(nodes).map((n) => n.name)
  assert.deepEqual(sorted, ['[bracket].md', '0511-sprint.md'])
})

test('sortTreeNodes does not mutate its input', () => {
  const nodes = [node('b.md'), node('a.md')]
  const before = nodes.map((n) => n.id)
  sortTreeNodes(nodes)
  assert.deepEqual(
    nodes.map((n) => n.id),
    before
  )
})

test('deriveVisibleFiles hides descendants of collapsed note-like folders', () => {
  const raw = [
    node('db', true),
    node('db/row-a.md'),
    node('db/nested', true),
    node('db/nested/deep.md'),
    node('notes', true),
    node('notes/keep.md')
  ]
  const databases = [{ folderPath: 'db' }]

  const visible = deriveVisibleFiles(raw, ROOT, databases, new Set()).map((n) => n.id)
  assert.ok(visible.includes(`${ROOT}/db`), 'the database folder itself stays visible')
  assert.ok(!visible.includes(`${ROOT}/db/row-a.md`), 'direct children collapse')
  assert.ok(!visible.includes(`${ROOT}/db/nested/deep.md`), 'deep descendants collapse')
  assert.ok(visible.includes(`${ROOT}/notes/keep.md`), 'unrelated files are untouched')
})

test('deriveVisibleFiles reveals descendants when browsing as folder', () => {
  const raw = [
    node('db', true),
    node('db/row-a.md'),
    node('db/nested', true),
    node('db/nested/deep.md')
  ]
  const databases = [{ folderPath: 'db' }]

  const visible = deriveVisibleFiles(raw, ROOT, databases, new Set([`${ROOT}/db`])).map((n) => n.id)
  assert.ok(visible.includes(`${ROOT}/db/row-a.md`))
  assert.ok(visible.includes(`${ROOT}/db/nested/deep.md`))
})

test('deriveVisibleFiles collapses meeting folders the same way', () => {
  const raw = [
    node('m', true, { isMeeting: true }),
    node('m/note.md'),
    node('m/records', true),
    node('m/records/record.json')
  ]
  const visible = deriveVisibleFiles(raw, ROOT, [], new Set()).map((n) => n.id)
  assert.deepEqual(visible, [`${ROOT}/m`])
})

test('deriveVisibleFiles agrees with the old prefix scan on nested note-like folders', () => {
  // A database folder nested inside a collapsed meeting folder: both the old
  // scan and the ancestor walk must hide everything under the meeting folder.
  const raw = [
    node('m', true, { isMeeting: true }),
    node('m/inner', true),
    node('m/inner/row.md'),
    node('other', true),
    node('other/file.md')
  ]
  const databases = [{ folderPath: 'm/inner' }]
  const notePaths = new Set([`${ROOT}/m`, `${ROOT}/m/inner`])

  const visible = new Set(deriveVisibleFiles(raw, ROOT, databases, new Set()).map((n) => n.id))
  for (const n of raw) {
    const expectedHidden = referenceHidden(n.id, notePaths, new Set())
    assert.equal(
      visible.has(n.id),
      !expectedHidden,
      `${n.id} visibility must match the old prefix scan`
    )
  }
})

test('deriveVisibleFiles hides workspace settings contents unless browsed', () => {
  const raw = [
    node('.maek', true, { isWorkspaceSettings: true, workspaceSettingsKind: 'maek' }),
    node('.maek/config.json')
  ]
  const collapsed = deriveVisibleFiles(raw, ROOT, [], new Set()).map((n) => n.id)
  assert.deepEqual(collapsed, [`${ROOT}/.maek`])

  const browsed = deriveVisibleFiles(raw, ROOT, [], new Set([`${ROOT}/.maek`])).map((n) => n.id)
  assert.ok(browsed.includes(`${ROOT}/.maek/config.json`))
})

test('deriveVisibleFiles returns nothing without a workspace root', () => {
  assert.deepEqual(deriveVisibleFiles([node('a.md')], null, [], new Set()), [])
})

test('deriveSearchableFiles keeps note-like descendants but drops settings', () => {
  const raw = [
    node('db', true),
    node('db/row-a.md'),
    node('.maek', true, { isWorkspaceSettings: true }),
    node('.maek/config.json'),
    node('plain.md')
  ]
  const ids = deriveSearchableFiles(raw, ROOT, [{ folderPath: 'db' }]).map((n) => n.id)

  assert.ok(ids.includes(`${ROOT}/db/row-a.md`), 'search must see inside database folders')
  assert.ok(ids.includes(`${ROOT}/plain.md`))
  assert.ok(!ids.some((id) => id.includes('.maek')), 'settings stay out of search')
})

test('deriveSearchableFiles tags database and meeting folders', () => {
  const raw = [node('db', true), node('m', true, { isMeeting: true }), node('plain.md')]
  const byId = new Map(
    deriveSearchableFiles(raw, ROOT, [{ folderPath: 'db' }]).map((n) => [n.id, n])
  )
  assert.equal(byId.get(`${ROOT}/db`).isDatabase, true)
  assert.equal(byId.get(`${ROOT}/m`).isMeeting, true)
  assert.equal(byId.get(`${ROOT}/plain.md`).isDatabase, false)
})

test('hidden files toggle drops dot paths but keeps settings folders', () => {
  const raw = [
    node('.maek', true, { isWorkspaceSettings: true }),
    node('.maek/tabs.json'),
    node('.hidden.md'),
    node('.cfg', true),
    node('.cfg/inner.md'),
    node('docs', true),
    node('docs/.draft.md'),
    node('docs/a.md')
  ]
  const ids = (list) => list.map((n) => n.id.slice(ROOT.length + 1)).sort()
  assert.deepEqual(ids(deriveVisibleFiles(raw, ROOT, [], new Set(), { showHiddenFiles: false })), [
    '.maek',
    'docs',
    'docs/a.md'
  ])
  assert.deepEqual(
    ids(deriveVisibleFiles(raw, ROOT, [], new Set(), { showHiddenFiles: true })),
    ids(deriveVisibleFiles(raw, ROOT, []))
  )
  assert.deepEqual(ids(deriveSearchableFiles(raw, ROOT, [], { showHiddenFiles: false })), [
    'docs',
    'docs/a.md'
  ])
})
