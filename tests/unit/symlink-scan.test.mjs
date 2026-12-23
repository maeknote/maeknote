import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadTs } from '../lib/loadTs.mjs'
const { scanDirectoryAsync, rescanDirectoryShallow, reconcileDirectories } = await loadTs(
  'src/main/fs/fileSystem.ts'
)
const { findDatabaseManifestFolders } = await loadTs('src/main/maek/databaseManifest.ts')
const { buildWatchPolicy } = await loadTs('src/main/fs/watchPolicy.ts')

test('external links expand once, internal aliases stay leaves, dangling links disappear', async () => {
  const fixture = mkdtempSync(join(tmpdir(), 'maek-links-'))
  try {
    const root = join(fixture, 'root'),
      external = join(fixture, 'external')
    mkdirSync(root)
    mkdirSync(external)
    mkdirSync(join(root, 'inside'))
    writeFileSync(join(root, 'inside', 'note.md'), 'x')
    writeFileSync(join(external, 'out.md'), 'x')
    writeFileSync(join(external, '.maek-database.json'), '{}')
    symlinkSync(external, join(root, 'external'))
    symlinkSync(join(root, 'inside'), join(root, 'internal'))
    symlinkSync(join(root, 'inside', 'note.md'), join(root, 'file.md'))
    symlinkSync(join(fixture, 'gone'), join(root, 'dangling'))
    symlinkSync(external, join(external, 'cycle'))
    symlinkSync(root, join(external, 'back'))
    const files = await scanDirectoryAsync(root)
    const names = files.map((f) => f.id.slice(root.length + 1))
    assert.ok(names.includes('external/out.md'))
    assert.ok(names.includes('internal'))
    assert.ok(!names.includes('internal/note.md'))
    assert.ok(!names.includes('dangling'))
    assert.ok(!names.some((n) => n.startsWith('external/cycle/')))
    assert.ok(!names.some((n) => n.startsWith('external/back/')))
    assert.equal(files.find((f) => f.name === 'file.md').isSymlink, true)
    assert.equal(files.find((f) => f.name === 'file.md').isDir, false)
    assert.deepEqual(
      await scanDirectoryAsync(root, { startPath: join(root, 'external', 'cycle') }),
      []
    )
    const internal = await rescanDirectoryShallow(join(root, 'internal'), root)
    assert.equal(internal.changes.length, 0)
    const reconciled = await reconcileDirectories(root, [{ path: root, knownChildren: [] }])
    assert.ok(reconciled.changes.some((c) => c.node?.isSymlink))
    assert.ok(!reconciled.changes.some((c) => c.node?.id === join(root, 'internal', 'note.md')))
    assert.deepEqual(await findDatabaseManifestFolders(root), [join(root, 'external')])
    const policy = buildWatchPolicy(
      root,
      { fileCount: 6000, directoryCount: 1 },
      {
        expandedFolderPaths: [join(root, 'external'), join(root, 'external', 'cycle')],
        databaseFolderPaths: [join(root, 'internal')],
        openFilePaths: []
      }
    )
    assert.deepEqual(
      policy.roots.map((r) => r.path),
      [root]
    )
  } finally {
    rmSync(fixture, { recursive: true, force: true })
  }
})
