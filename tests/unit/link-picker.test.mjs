// Link to Note picker: which files it offers, their order, and that search finds them.

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'

const { isOpenableFileName, getPreviewFormatFromPath } = await loadTs(
  'src/shared/previewFormats.ts'
)
const { selectLinkTargets, getLinkTargets, linkTargetTier, orderEmptyState } = await loadTs(
  'src/renderer/features/editor/components/note-picker/linkTargets.ts'
)
const { getFileListSearchIndex, scoreFiles } = await loadTs(
  'src/renderer/features/search/utils/fuzzySearch.ts'
)

const ROOT = '/w'
const node = (path, extra = {}) => {
  const slash = path.lastIndexOf('/')
  return {
    id: path,
    name: path.slice(slash + 1),
    parent: path.slice(0, slash),
    isDir: false,
    ...extra
  }
}

test('openable files are notes and every preview format', () => {
  for (const name of [
    'Plan.md',
    'PLAN.MD',
    'page.html',
    'page.htm',
    'paper.pdf',
    'shot.png',
    'clip.mp4',
    'train.py',
    'data.json',
    'table.csv',
    'run.log',
    'Dockerfile',
    'folder/.gitignore'
  ]) {
    assert.equal(isOpenableFileName(name), true, name)
  }
  for (const name of ['weights.npz', 'archive.zip', 'model.pkl', 'mesh.stl', 'README', '.bashrc']) {
    assert.equal(isOpenableFileName(name), false, name)
  }
})

test('preview format detection matches node extname rules', () => {
  assert.equal(getPreviewFormatFromPath('/w/a/b/report.HTML'), 'html')
  assert.equal(getPreviewFormatFromPath('/w/a/clip.MOV'), 'video')
  assert.equal(getPreviewFormatFromPath('/w/a/.gitignore'), 'text')
  assert.equal(getPreviewFormatFromPath('/w/a/notes.md'), null)
  assert.equal(getPreviewFormatFromPath('/w/a/file.'), null)
})

test('link targets keep databases and openable files, drop folders and unsupported files', () => {
  const files = [
    node('/w/notes', { isDir: true }),
    node('/w/Tasks', { isDir: true, isDatabase: true }),
    node('/w/notes/A.md'),
    node('/w/career/2026-12-14-palantir-fde-readings.html'),
    node('/w/data/weights.npz'),
    node('/w/img/shot.png')
  ]
  assert.deepEqual(
    selectLinkTargets(files).map((f) => f.id),
    [
      '/w/Tasks',
      '/w/notes/A.md',
      '/w/career/2026-12-14-palantir-fde-readings.html',
      '/w/img/shot.png'
    ]
  )
  assert.equal(getLinkTargets(files), getLinkTargets(files), 'cached per files array')
})

test('tiers put notes, databases and HTML pages first', () => {
  assert.equal(linkTargetTier(node('/w/A.md')), 0)
  assert.equal(linkTargetTier(node('/w/T', { isDir: true, isDatabase: true })), 0)
  assert.equal(linkTargetTier(node('/w/p.HTML')), 0)
  assert.equal(linkTargetTier(node('/w/shot.png')), 1)
  assert.equal(linkTargetTier(node('/w/train.py')), 1)
})

test('empty query order: recents, then tier 0, then tier 1, without the source note', () => {
  const targets = [
    node('/w/img/a.png'),
    node('/w/notes/A.md'),
    node('/w/src/train.py'),
    node('/w/notes/B.md'),
    node('/w/page.html'),
    node('/w/notes/Self.md')
  ]
  const ordered = orderEmptyState(
    targets,
    ['/w/src/train.py', '/w/gone.md', '/w/notes/Self.md'],
    '/w/notes/Self.md'
  )
  assert.deepEqual(
    ordered.map((f) => f.id),
    ['/w/src/train.py', '/w/notes/A.md', '/w/notes/B.md', '/w/page.html', '/w/img/a.png']
  )
})

test('search finds an HTML page by name and by date prefix', () => {
  const files = [
    node('/w/200_Work_Areas/202_Career/2026-12-14-palantir-fde-readings.html'),
    node('/w/notes/Weekly.md'),
    node('/w/img/shot.png')
  ]
  const fuse = getFileListSearchIndex(selectLinkTargets(files), ROOT)
  for (const query of ['palantir', '2026-12-14']) {
    const results = scoreFiles(fuse, query)
    assert.equal(results[0]?.file.name, '2026-12-14-palantir-fde-readings.html', query)
  }
})
