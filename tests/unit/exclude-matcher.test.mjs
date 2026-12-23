import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadTs } from '../lib/loadTs.mjs'
const { getExcludeMatcher } = await loadTs('src/main/fs/excludeMatcher.ts')
const { writeExplorerSettings } = await loadTs('src/main/fs/explorerSettings.ts')
const { scanDirectoryAsync, reconcileDirectories, rescanDirectoryShallow } = await loadTs(
  'src/main/fs/fileSystem.ts'
)

test('globs, nested gitignore, negation, live invalidation and all tree readers agree', async () => {
  const root = mkdtempSync(join(tmpdir(), 'maek-exclude-'))
  try {
    mkdirSync(join(root, 'docs'))
    mkdirSync(join(root, 'archive'))
    for (const name of ['keep.md', 'drop.md', 'a.tmp']) writeFileSync(join(root, name), 'x')
    writeFileSync(join(root, 'docs', 'draft.md'), 'x')
    writeFileSync(join(root, 'docs', 'keep.md'), 'x')
    writeFileSync(join(root, '.gitignore'), '*.md\n!keep.md\n')
    writeFileSync(join(root, 'docs', '.gitignore'), '!draft.md\n')
    writeExplorerSettings(root, {
      showHiddenFiles: false,
      shownHiddenPaths: [],
      excludePatterns: ['**/*.tmp', 'archive/**'],
      respectGitignore: true
    })
    const excluded = getExcludeMatcher(root)
    assert.equal(excluded(join(root, 'a.tmp'), false), true)
    assert.equal(excluded(join(root, 'archive', 'x.txt'), false), true)
    assert.equal(excluded(join(root, 'keep.md'), false), false)
    assert.equal(excluded(join(root, 'drop.md'), false), true)
    assert.equal(excluded(join(root, 'docs', 'draft.md'), false), false)
    writeFileSync(join(root, 'docs', '.gitignore'), 'draft.md\n')
    assert.equal(excluded(join(root, 'docs', 'draft.md'), false), true)
    const scan = await scanDirectoryAsync(root, { showHiddenFiles: false })
    assert.ok(
      !scan.some((f) => f.name === 'a.tmp' || f.name === 'drop.md' || f.name === 'draft.md')
    )
    const shallow = await rescanDirectoryShallow(root)
    assert.ok(!shallow.changes.some((c) => c.node?.name === 'a.tmp'))
    const reconcile = await reconcileDirectories(root, [
      { path: root, knownChildren: [join(root, 'a.tmp')] }
    ])
    assert.ok(reconcile.changes.some((c) => c.op === 'delete' && c.path === join(root, 'a.tmp')))
    writeFileSync(join(root, '.gitignore'), 'docs/\n')
    writeFileSync(join(root, 'docs', '.gitignore'), '!keep.md\n')
    assert.equal(
      excluded(join(root, 'docs', 'keep.md'), false),
      true,
      'excluded parent cannot be resurrected'
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
