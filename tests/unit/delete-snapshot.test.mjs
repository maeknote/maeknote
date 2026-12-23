import assert from 'node:assert/strict'
import test from 'node:test'
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  readlink,
  symlink,
  lstat,
  rm,
  chmod,
  utimes,
  readdir
} from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { loadTs } from '../lib/loadTs.mjs'
const { DeleteSnapshotStore, fileFingerprint, SNAPSHOT_LIMITS } = await loadTs(
  'src/main/fs/deleteSnapshot.ts'
)
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'maek-snapshot-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}
test('restores a complete folder, hidden bytes, empty folders, links, mode and mtime', async (t) => {
  const dir = await fixture(t),
    path = join(dir, 'folder')
  await mkdir(path)
  await mkdir(join(path, 'empty'))
  await writeFile(join(path, '.hidden'), Buffer.from([0, 255, 4]))
  await chmod(join(path, '.hidden'), 0o640)
  await utimes(join(path, '.hidden'), 1700000000, 1700000000)
  await symlink('../missing-target', join(path, 'link'))
  const store = new DeleteSnapshotStore()
  const token = await store.capture(path, 1)
  assert.ok(token)
  await rm(path, { recursive: true })
  await store.restore(token, 1)
  assert.deepEqual(await readFile(join(path, '.hidden')), Buffer.from([0, 255, 4]))
  assert.equal((await lstat(join(path, '.hidden'))).mode & 0o777, 0o640)
  assert.equal((await lstat(join(path, '.hidden'))).mtimeMs, 1700000000000)
  assert.deepEqual(await readdir(join(path, 'empty')), [])
  assert.equal(await readlink(join(path, 'link')), '../missing-target')
})
test('file and dangling root symlink snapshots restore without following links', async (t) => {
  const dir = await fixture(t),
    path = join(dir, 'item')
  const store = new DeleteSnapshotStore()
  await writeFile(path, 'hello')
  const file = await store.capture(path, 2)
  await rm(path)
  await store.restore(file, 2)
  assert.equal(await readFile(path, 'utf8'), 'hello')
  await rm(path)
  await symlink('absent', path)
  const link = await store.capture(path, 2)
  await rm(path)
  await store.restore(link, 2)
  assert.equal(await readlink(path), 'absent')
})
test('all capture limits reject the entire snapshot', async (t) => {
  const dir = await fixture(t),
    path = join(dir, 'folder')
  await mkdir(path)
  await writeFile(join(path, 'one'), 'abcd')
  await writeFile(join(path, 'two'), 'abcd')
  const store = new DeleteSnapshotStore()
  for (const limits of [{ fileBytes: 3 }, { totalBytes: 7 }, { entries: 2 }]) {
    assert.equal(await store.capture(path, 1, { ...SNAPSHOT_LIMITS, ...limits }), null)
  }
})
test('restore refuses occupied paths and cross-window tokens; discard and clear isolate owners', async (t) => {
  const dir = await fixture(t),
    path = join(dir, 'file')
  await writeFile(path, 'old')
  const store = new DeleteSnapshotStore(),
    token = await store.capture(path, 1)
  await assert.rejects(store.restore(token, 1), /CONFLICT_EXISTS/)
  assert.equal(await readFile(path, 'utf8'), 'old')
  await assert.rejects(store.restore(token, 2), /no longer available/)
  store.discard([token], 2)
  assert.equal(store.has(token, 1), true)
  store.clear(2)
  assert.equal(store.has(token, 1), true)
  store.discard([token], 1)
  assert.equal(store.has(token, 1), false)
})
test('failed staging leaves no root or temporary tree', async (t) => {
  const dir = await fixture(t),
    parent = join(dir, 'parent'),
    path = join(parent, 'item')
  await mkdir(parent)
  await writeFile(path, 'data')
  const store = new DeleteSnapshotStore(),
    token = await store.capture(path, 1)
  await rm(parent, { recursive: true })
  await assert.rejects(store.restore(token, 1))
  assert.deepEqual(await readdir(dir), [])
})
test('LRU budget evicts oldest snapshots, restore refreshes recency', async (t) => {
  const dir = await fixture(t),
    path = join(dir, 'item')
  await writeFile(path, '1234')
  const store = new DeleteSnapshotStore(520)
  const a = await store.capture(path, 1),
    b = await store.capture(path, 1)
  await rm(path)
  await store.restore(a, 1)
  const c = await store.capture(path, 1)
  assert.equal(store.has(a, 1), true)
  assert.equal(store.has(b, 1), false)
  assert.equal(store.has(c, 1), true)
})
test('creation fingerprints distinguish changed files and nonempty folders', async (t) => {
  const dir = await fixture(t),
    path = join(dir, 'item')
  await writeFile(path, '')
  const empty = await fileFingerprint(path)
  await writeFile(path, 'changed')
  assert.notEqual(await fileFingerprint(path), empty)
  assert.equal(await fileFingerprint(dir), null)
  await rm(path)
  assert.equal(await fileFingerprint(dir), 'empty-directory')
})

test('failure after staging cleans the temporary tree and never publishes the root', async (t) => {
  const fs = (await import('node:fs/promises')).default
  const { syncBuiltinESMExports } = await import('node:module')
  const dir = await fixture(t),
    path = join(dir, 'folder')
  await mkdir(path)
  await writeFile(join(path, 'file'), 'data')
  const store = new DeleteSnapshotStore(),
    token = await store.capture(path, 1)
  await rm(path, { recursive: true })
  const original = fs.chmod
  try {
    fs.chmod = async () => {
      throw new Error('injected metadata failure')
    }
    syncBuiltinESMExports()
    await assert.rejects(store.restore(token, 1), /injected metadata failure/)
    assert.deepEqual(await readdir(dir), [])
  } finally {
    fs.chmod = original
    syncBuiltinESMExports()
  }
})
