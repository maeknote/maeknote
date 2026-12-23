// Shared block A: exact-case existence check on a case-insensitive volume.

import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadTs } from '../lib/loadTs.mjs'

const { createExactCaseProbe } = await loadTs('src/main/fs/exactPath.ts')

function tmp() {
  return mkdtempSync(join(tmpdir(), 'exact-path-'))
}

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

test('nothing exists in a folder that cannot be read', async () => {
  assert.equal(await createExactCaseProbe().exists('/no/such/parent/file.md'), false)
})
