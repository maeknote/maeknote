import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadTs } from '../lib/loadTs.mjs'
const { listWorkspaceMarkdown, UNLIMITED_SCAN, MarkdownScanLimitError } = await loadTs(
  'src/main/fs/markdownWalk.ts'
)
test('caller limits distinguish notes and entries; unlimited reports the complete count', async () => {
  const root = await mkdtemp(join(tmpdir(), 'maek-walk-'))
  try {
    await Promise.all(
      Array.from({ length: 5 }, (_, i) => writeFile(join(root, i + '.md'), '# Note'))
    )
    for (const [limits, kind, limit] of [
      [{ maxNotes: 3, maxEntries: Infinity }, 'notes', 3],
      [{ maxNotes: Infinity, maxEntries: 4 }, 'entries', 4]
    ])
      await assert.rejects(
        listWorkspaceMarkdown(root, '', limits),
        (e) => e instanceof MarkdownScanLimitError && e.kind === kind && e.limit === limit
      )
    const counts = []
    assert.equal(
      (await listWorkspaceMarkdown(root, '', UNLIMITED_SCAN, (n) => counts.push(n))).length,
      5
    )
    assert.equal(counts.at(-1), 5)
    assert.deepEqual(
      counts,
      counts.toSorted((a, b) => a - b)
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
