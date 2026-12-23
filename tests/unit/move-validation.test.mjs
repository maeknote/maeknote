// P1 Item 1: validateMove allows a case-only rename of the same entry, still
// rejects a conflict with a different file, and still rejects moving a folder
// into itself.

import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadTs } from '../lib/loadTs.mjs'

const { validateMove } = await loadTs('src/main/fs/moveValidation.ts')

function tmp() {
  return mkdtempSync(join(tmpdir(), 'move-validation-'))
}

test('a case-only rename validates', () => {
  const dir = tmp()
  try {
    writeFileSync(join(dir, 'note.md'), 'x')
    const result = validateMove(join(dir, 'note.md'), join(dir, 'Note.md'))
    assert.equal(result.valid, true, result.errorMessage)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a conflict with a different existing file still fails', () => {
  const dir = tmp()
  try {
    writeFileSync(join(dir, 'note.md'), 'x')
    writeFileSync(join(dir, 'other.md'), 'y')
    const result = validateMove(join(dir, 'note.md'), join(dir, 'other.md'))
    assert.equal(result.valid, false)
    assert.equal(result.errorCode, 'NAME_CONFLICT')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('moving a folder into itself still fails', () => {
  const dir = tmp()
  try {
    mkdirSync(join(dir, 'folder'))
    const result = validateMove(join(dir, 'folder'), join(dir, 'folder', 'folder'))
    assert.equal(result.valid, false)
    assert.equal(result.errorCode, 'SELF_REFERENCE')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a missing source fails with NOT_FOUND', () => {
  const dir = tmp()
  try {
    const result = validateMove(join(dir, 'missing.md'), join(dir, 'x.md'))
    assert.equal(result.valid, false)
    assert.equal(result.errorCode, 'NOT_FOUND')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
