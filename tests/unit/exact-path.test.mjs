// Shared block A: exact-case existence check on a case-insensitive volume.

import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadTs } from '../lib/loadTs.mjs'

const { existsExactCase, createExactCaseProbe } = await loadTs('src/main/fs/exactPath.ts')

function tmp() {
  return mkdtempSync(join(tmpdir(), 'exact-path-'))
}

test('existsExactCase is true for the exact name', async () => {
  const dir = tmp()
  try {
    writeFileSync(join(dir, 'note.md'), 'x')
    assert.equal(await existsExactCase(join(dir, 'note.md')), true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('existsExactCase is false for a different case on a case-insensitive volume', async () => {
  const dir = tmp()
  try {
    writeFileSync(join(dir, 'note.md'), 'x')
    // On macOS this file is reachable as Note.md, but the exact name differs.
    assert.equal(await existsExactCase(join(dir, 'Note.md')), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('existsExactCase is false when the file is absent', async () => {
  const dir = tmp()
  try {
    assert.equal(await existsExactCase(join(dir, 'missing.md')), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('existsExactCase is false when the parent cannot be read', async () => {
  assert.equal(await existsExactCase('/no/such/parent/file.md'), false)
})

test('createExactCaseProbe caches the parent listing and matches exact case', async () => {
  const dir = tmp()
  try {
    writeFileSync(join(dir, 'a.md'), 'x')
    writeFileSync(join(dir, 'b.md'), 'x')
    const probe = createExactCaseProbe()
    assert.equal(await probe.exists(join(dir, 'a.md')), true)
    assert.equal(await probe.exists(join(dir, 'b.md')), true)
    assert.equal(await probe.exists(join(dir, 'A.md')), false)
    assert.equal(await probe.exists(join(dir, 'c.md')), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
