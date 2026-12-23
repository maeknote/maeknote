// P1 Item 8: live file-name validation rules.

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadTs } from '../lib/loadTs.mjs'

const { validateFileName } = await loadTs(
  'src/renderer/features/explorer/utils/validateFileName.ts'
)

const base = { siblings: [], isDir: false, showHiddenFiles: false }

test('empty or whitespace-only name is an error', () => {
  assert.equal(validateFileName({ ...base, name: '' }).severity, 'error')
  assert.equal(validateFileName({ ...base, name: '   ' }).severity, 'error')
})

test('a slash in the name is an error', () => {
  const r = validateFileName({ ...base, name: 'a/b.md' })
  assert.equal(r.severity, 'error')
  assert.match(r.message, /"\/"/)
})

test('. and .. are reserved', () => {
  assert.equal(validateFileName({ ...base, name: '.' }).severity, 'error')
  assert.equal(validateFileName({ ...base, name: '..' }).severity, 'error')
})

test('names over 255 UTF-8 bytes are an error (Korean counts multi-byte)', () => {
  // Each Korean syllable is 3 UTF-8 bytes; 86 * 3 = 258 > 255.
  const korean = '가'.repeat(86)
  assert.equal(validateFileName({ ...base, name: korean }).severity, 'error')
  // 85 syllables = 255 bytes, exactly at the limit (allowed).
  assert.equal(validateFileName({ ...base, name: '가'.repeat(85) }), null)
})

test('a sibling with the same name is an error, on macOS in any case, self excluded', () => {
  const same = validateFileName({ ...base, name: 'note.md', siblings: ['note.md', 'other.md'] })
  assert.equal(same.severity, 'error')
  const otherCase = validateFileName({ ...base, name: 'Note.md', siblings: ['note.md'] })
  assert.equal(otherCase?.severity, process.platform === 'darwin' ? 'error' : undefined)
  // A case-only rename of the entry itself is allowed.
  assert.equal(
    validateFileName({ ...base, name: 'Note.md', currentName: 'note.md', siblings: ['other.md'] }),
    null
  )
})

test('NFC and NFD forms of a Korean name collide as the same sibling', () => {
  const nfc = '한글.md'.normalize('NFC')
  const nfd = '한글.md'.normalize('NFD')
  const r = validateFileName({ ...base, name: nfc, siblings: [nfd] })
  assert.equal(r.severity, 'error')
})

test('leading/trailing whitespace is a warning', () => {
  const r = validateFileName({ ...base, name: 'note .md' })
  // internal space is fine; trailing space triggers the warning
  assert.equal(validateFileName({ ...base, name: 'note.md ' }).severity, 'warning')
  assert.equal(r, null)
})

test('a dotfile is a warning when hidden files are off', () => {
  const r = validateFileName({ ...base, name: '.secret' })
  assert.equal(r.severity, 'warning')
  assert.equal(validateFileName({ ...base, name: '.secret', showHiddenFiles: true }), null)
})

test('dropping .md from a note is a warning', () => {
  const r = validateFileName({ ...base, name: 'note', currentName: 'note.md' })
  assert.equal(r.severity, 'warning')
  assert.match(r.message, /\.md/)
})

test('a clean name validates', () => {
  assert.equal(validateFileName({ ...base, name: 'Fresh Note.md', siblings: ['x.md'] }), null)
})
