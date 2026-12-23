// Atomic save + conflict check (src/main/fs/safeWrite.ts) against a real
// temporary directory.

import assert from 'node:assert/strict'
import test from 'node:test'
import {
  chmod,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  unlink,
  utimes,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadTs } from '../lib/loadTs.mjs'

const { writeFileSafely, createBaseline, SafeWriteError } = await loadTs('src/main/fs/safeWrite.ts')

async function withDir(run) {
  const dir = await mkdtemp(join(tmpdir(), 'maek-save-'))
  try {
    await run(dir)
  } finally {
    await chmod(dir, 0o755).catch(() => {})
    await rm(dir, { recursive: true, force: true })
  }
}

async function baselineOf(path) {
  return createBaseline(await readFile(path), await stat(path))
}

async function expectCode(promise, code) {
  await assert.rejects(promise, (err) => {
    assert.ok(err instanceof SafeWriteError, `expected SafeWriteError, got ${err}`)
    assert.equal(err.code, code)
    return true
  })
}

test('a save against the current baseline replaces the file and returns the new baseline', async () => {
  await withDir(async (dir) => {
    const file = join(dir, 'note.md')
    await writeFile(file, 'one')
    const base = await baselineOf(file)
    const next = await writeFileSafely(file, 'two', { base })
    assert.equal(await readFile(file, 'utf8'), 'two')
    assert.deepEqual(next, await baselineOf(file))
    // Consecutive saves chain on the returned baseline.
    await writeFileSafely(file, 'three', { base: next })
    assert.equal(await readFile(file, 'utf8'), 'three')
  })
})

test('an external edit after the read is a conflict and the disk copy survives', async () => {
  await withDir(async (dir) => {
    const file = join(dir, 'note.md')
    await writeFile(file, 'original')
    const base = await baselineOf(file)
    await writeFile(file, 'edited elsewhere')
    await expectCode(writeFileSafely(file, 'mine', { base }), 'CONFLICT_CHANGED')
    assert.equal(await readFile(file, 'utf8'), 'edited elsewhere')
  })
})

test('an external delete is a conflict; the file is not silently recreated', async () => {
  await withDir(async (dir) => {
    const file = join(dir, 'note.md')
    await writeFile(file, 'original')
    const base = await baselineOf(file)
    await unlink(file)
    await expectCode(writeFileSafely(file, 'mine', { base }), 'CONFLICT_DELETED')
    await assert.rejects(stat(file))
    // force = the user chose "Recreate".
    await writeFileSafely(file, 'mine', { base, force: true })
    assert.equal(await readFile(file, 'utf8'), 'mine')
  })
})

test('force overwrites an external change', async () => {
  await withDir(async (dir) => {
    const file = join(dir, 'note.md')
    await writeFile(file, 'original')
    const base = await baselineOf(file)
    await writeFile(file, 'edited elsewhere')
    await writeFileSafely(file, 'mine', { base, force: true })
    assert.equal(await readFile(file, 'utf8'), 'mine')
  })
})

test('an mtime-only change (sync tools, touch) is not a conflict', async () => {
  await withDir(async (dir) => {
    const file = join(dir, 'note.md')
    await writeFile(file, 'same')
    const base = await baselineOf(file)
    const later = new Date(Date.now() + 60_000)
    await utimes(file, later, later)
    await writeFileSafely(file, 'mine', { base })
    assert.equal(await readFile(file, 'utf8'), 'mine')
  })
})

test('no temporary file is left behind and the file mode is kept', async () => {
  await withDir(async (dir) => {
    const file = join(dir, 'note.md')
    await writeFile(file, 'one')
    await chmod(file, 0o640)
    await writeFileSafely(file, 'two', { base: await baselineOf(file) })
    assert.deepEqual(await readdir(dir), ['note.md'])
    assert.equal((await stat(file)).mode & 0o777, 0o640)
  })
})

test('a symlinked note stays a symlink and its target is updated', async () => {
  await withDir(async (dir) => {
    const target = join(dir, 'real.md')
    const link = join(dir, 'link.md')
    await writeFile(target, 'one')
    await symlink(target, link)
    await writeFileSafely(link, 'two', { base: await baselineOf(link) })
    assert.equal(await readFile(target, 'utf8'), 'two')
    const { lstat } = await import('node:fs/promises')
    assert.ok((await lstat(link)).isSymbolicLink())
  })
})

test('a read-only file fails with PERMISSION and keeps its content', async (t) => {
  if (process.getuid?.() === 0) return t.skip('root ignores file permissions')
  await withDir(async (dir) => {
    const file = join(dir, 'note.md')
    await writeFile(file, 'locked')
    await chmod(file, 0o444)
    await expectCode(writeFileSafely(file, 'mine', { base: await baselineOf(file) }), 'PERMISSION')
    assert.equal(await readFile(file, 'utf8'), 'locked')
  })
})

test('a writable file in a read-only folder still saves (in place)', async (t) => {
  if (process.getuid?.() === 0) return t.skip('root ignores file permissions')
  await withDir(async (dir) => {
    const file = join(dir, 'note.md')
    await writeFile(file, 'one')
    const base = await baselineOf(file)
    await chmod(dir, 0o555)
    await writeFileSafely(file, 'two', { base })
    assert.equal(await readFile(file, 'utf8'), 'two')
  })
})

test('createOnly never replaces an existing file', async () => {
  await withDir(async (dir) => {
    const file = join(dir, 'new.md')
    await writeFileSafely(file, 'first', { createOnly: true })
    await expectCode(writeFileSafely(file, 'second', { createOnly: true }), 'EXISTS')
    assert.equal(await readFile(file, 'utf8'), 'first')
  })
})

test('a missing parent folder is NOT_FOUND, a folder target is IS_DIRECTORY', async () => {
  await withDir(async (dir) => {
    await expectCode(writeFileSafely(join(dir, 'gone', 'note.md'), 'x'), 'NOT_FOUND')
    await expectCode(writeFileSafely(dir, 'x'), 'IS_DIRECTORY')
  })
})

test('writes without a baseline keep working for owned files (settings, templates)', async () => {
  await withDir(async (dir) => {
    const file = join(dir, 'config.json')
    await writeFile(file, '{}')
    await writeFileSafely(file, '{"a":1}')
    assert.equal(await readFile(file, 'utf8'), '{"a":1}')
  })
})
