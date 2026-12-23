import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'
const { pathKey, nameKey, normalizedPathIndex, rebasePath, isPathAtOrUnder } =
  await loadTs('src/shared/pathKey.ts')
const { indexFiles, createFuse, scoreFiles } = await loadTs(
  'src/renderer/features/search/utils/fuzzySearch.ts'
)

test('NFC comparison resolves original disk nodes without changing their ids', () => {
  const nfc = '/w/한글노트.md',
    nfd = nfc.normalize('NFD')
  const files = [{ id: nfd, name: '한글노트.md'.normalize('NFD'), parent: null, isDir: false }]
  const index = normalizedPathIndex(files)
  assert.equal(index, normalizedPathIndex(files))
  assert.equal(index.get(pathKey(nfc)), files[0])
  assert.equal(files[0].id, nfd)
  assert.equal(pathKey('/w/abc.md'), '/w/abc.md')
  assert.equal(nameKey('Note.MD', 'darwin'), 'note.md')
  assert.equal(nameKey('Note.MD', 'linux'), 'Note.MD')
  assert.equal(isPathAtOrUnder(nfd, '/w'), true)
  const folder = '/w/한글',
    child = `${folder.normalize('NFD')}/child.md`
  assert.equal(rebasePath(child, folder, '/w/new'), '/w/new/child.md')
  assert.equal(rebasePath('/w/한글-other/a', folder, '/w/new'), '/w/한글-other/a')
  const found = scoreFiles(createFuse(indexFiles(files, () => '')), '한글노트')
  assert.equal(found[0].file.id, nfd)
})
