// P1 Item 5: EventDam re-checks deletes against disk (exact case) before
// emitting them, so transient false `unlink` events don't flicker the tree,
// while case-only renames keep their delete.

import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadTs } from '../lib/loadTs.mjs'

const { EventDam } = await loadTs('src/main/fs/eventDam.ts')

function tmp() {
  return mkdtempSync(join(tmpdir(), 'event-dam-'))
}

function collect(root) {
  const batches = []
  const dam = new EventDam(root, (list) => batches.push(list), { debounceMs: 5, maxHoldMs: 20 })
  return { dam, batches }
}

const settle = () => new Promise((r) => setTimeout(r, 60))

test('a delete for a file that still exists (exact name) is dropped', async () => {
  const dir = tmp()
  try {
    writeFileSync(join(dir, 'note.md'), 'x')
    const { dam, batches } = collect(dir)
    dam.push({ type: 'unlink', path: join(dir, 'note.md'), timestamp: 1 })
    await dam.flush()
    await settle()
    const deletes = batches.flatMap((b) => b.changes).filter((c) => c.op === 'delete')
    assert.equal(deletes.length, 0, 'the false delete should be dropped')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a case-rename delete (Note.md on disk, unlink note.md) is kept', async () => {
  const dir = tmp()
  try {
    // Simulate the post-rename state: the exact name "note.md" is gone.
    writeFileSync(join(dir, 'Note.md'), 'x')
    const { dam, batches } = collect(dir)
    dam.push({ type: 'unlink', path: join(dir, 'note.md'), timestamp: 1 })
    await dam.flush()
    await settle()
    const deletes = batches.flatMap((b) => b.changes).filter((c) => c.op === 'delete')
    assert.equal(deletes.length, 1)
    assert.equal(deletes[0].path, join(dir, 'note.md'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a real delete is kept', async () => {
  const dir = tmp()
  try {
    const { dam, batches } = collect(dir)
    dam.push({ type: 'unlink', path: join(dir, 'gone.md'), timestamp: 1 })
    await dam.flush()
    await settle()
    const deletes = batches.flatMap((b) => b.changes).filter((c) => c.op === 'delete')
    assert.equal(deletes.length, 1)
    assert.equal(deletes[0].path, join(dir, 'gone.md'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('flushes keep their emit order', async () => {
  const dir = tmp()
  try {
    const { dam, batches } = collect(dir)
    dam.push({ type: 'add', path: join(dir, 'a.md'), timestamp: 1 })
    writeFileSync(join(dir, 'a.md'), 'x')
    const first = dam.flush()
    dam.push({ type: 'add', path: join(dir, 'b.md'), timestamp: 2 })
    writeFileSync(join(dir, 'b.md'), 'x')
    const second = dam.flush()
    await Promise.all([first, second])
    const seqs = batches.map((b) => b.seq)
    assert.deepEqual(
      seqs,
      [...seqs].sort((x, y) => x - y),
      'seq must be strictly increasing in emit order'
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('destroy cancels already queued asynchronous flushes and allows a fresh start', async () => {
  const dir = tmp()
  try {
    const { dam, batches } = collect(dir)
    dam.push({ type: 'unlink', path: join(dir, 'gone.md'), timestamp: 1 })
    const pending = dam.flush()
    dam.destroy()
    await pending
    assert.equal(batches.length, 0)
    dam.push({ type: 'unlink', path: join(dir, 'new.md'), timestamp: 2 })
    await dam.flush()
    assert.equal(batches.length, 1)
    dam.destroy()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
