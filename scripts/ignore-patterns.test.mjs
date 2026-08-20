import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import test from 'node:test'

const repoRoot = process.cwd()

function read(path) {
  return readFileSync(join(repoRoot, path), 'utf8')
}

const SHARED = 'src/main/fs/ignorePatterns.ts'

// Every module that walks the workspace tree. If a new walker is added it must
// be listed here so it cannot quietly ship its own divergent ignore list.
const WALKERS = [
  'src/main/fs/fileSystem.ts',
  'src/main/workers/fileWatcherWorker.ts',
  'src/main/maek/databaseManifest.ts'
]

test('shared ignore list exists and excludes dependency trees', () => {
  assert.equal(existsSync(join(repoRoot, SHARED)), true, `expected ${SHARED} to exist`)
  const source = read(SHARED)

  // A single unignored virtualenv contributed ~25k nodes to a real workspace,
  // which is what made the file tree slow. These must stay excluded.
  for (const name of ['node_modules', '.venv', 'venv', 'site-packages', '__pycache__', '.git']) {
    assert.equal(
      source.includes(`'${name}'`),
      true,
      `expected HEAVY_DIRECTORY_NAMES to exclude ${name}`
    )
  }
})

test('shared ignore list keeps generic user-folder names out', () => {
  const source = read(SHARED)
  // Names a user could plausibly pick for a real notes folder. Ignoring these
  // would silently hide the user's own content from the tree.
  for (const name of ['env', 'target', 'vendor', 'lib', 'src', 'docs']) {
    assert.equal(
      new RegExp(`^\\s*'${name}',?\\s*$`, 'm').test(source),
      false,
      `did not expect HEAVY_DIRECTORY_NAMES to exclude the generic name ${name}`
    )
  }
})

test('every workspace walker derives from the shared ignore list', () => {
  for (const path of WALKERS) {
    assert.equal(existsSync(join(repoRoot, path)), true, `expected ${path} to exist`)
    const source = read(path)
    assert.equal(
      source.includes('HEAVY_DIRECTORY_NAMES'),
      true,
      `${path} must build its ignore set from HEAVY_DIRECTORY_NAMES, not a local copy`
    )
    assert.equal(
      /new Set\(\[\s*'node_modules'/.test(source),
      false,
      `${path} still declares its own inline ignore list — it will drift from ${SHARED}`
    )
  }
})

test('workspace settings folders stay visible to the file tree scanner', () => {
  // .maek / .codex / .claude are surfaced as managed nodes by the scanner even
  // though the database manifest scan skips them. The shared list must not
  // decide this either way.
  const shared = read(SHARED)
  for (const name of ['.maek', '.codex', '.claude']) {
    assert.equal(
      shared.includes(`'${name}'`),
      false,
      `${name} is context-dependent and must not live in the shared list`
    )
  }
  const scanner = read('src/main/fs/fileSystem.ts')
  assert.equal(
    /WORKSPACE_SETTINGS_FOLDERS\s*=\s*new Set\(\['\.maek', '\.codex', '\.claude'\]\)/.test(scanner),
    true,
    'expected the scanner to keep treating workspace settings folders as visible'
  )
})
