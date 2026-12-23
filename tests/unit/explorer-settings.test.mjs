import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadTs } from '../lib/loadTs.mjs'

const settings = await loadTs('src/main/fs/explorerSettings.ts')
const { buildWatchPolicy } = await loadTs('src/main/fs/watchPolicy.ts')
const { scanDirectoryAsync, listHiddenEntries } = await loadTs('src/main/fs/fileSystem.ts')

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'maek-hidden-'))
  for (const dir of ['.maek', '.claude', '.cfg', 'docs', '.git', 'node_modules']) {
    mkdirSync(join(root, dir))
  }
  writeFileSync(join(root, '.hidden.md'), 'x')
  writeFileSync(join(root, '.cfg', 'inner.md'), 'x')
  writeFileSync(join(root, 'docs', '.draft.md'), 'x')
  writeFileSync(join(root, 'docs', 'a.md'), 'x')
  return root
}

test('hidden entry rules treat settings folders as hidden', () => {
  assert.equal(settings.isHiddenEntryName('.env'), true)
  assert.equal(settings.isHiddenEntryName('.maek'), true)
  assert.equal(settings.isHiddenEntryName('.claude'), true)
  assert.equal(settings.isHiddenEntryName('.codex'), true)
  assert.equal(settings.isHiddenEntryName('notes.md'), false)
  // Dot segments in the workspace root itself do not count.
  assert.equal(settings.isHiddenWorkspacePath('/u/.config/ws', '/u/.config/ws/a.md'), false)
  assert.equal(settings.isHiddenWorkspacePath('/u/ws', '/u/ws/docs/.draft.md'), true)
  assert.equal(settings.isHiddenWorkspacePath('/u/ws', '/u/ws/.maek/tabs.json'), true)
})

test('settings default to hidden and round-trip through the file', () => {
  const root = fixture()
  try {
    const hidden = {
      showHiddenFiles: false,
      shownHiddenPaths: [],
      watchMode: 'native',
      excludePatterns: [],
      respectGitignore: false,
      dismissedFolderHints: [],
      deferredFolders: []
    }
    assert.deepEqual(settings.readExplorerSettings(root), hidden)
    settings.writeExplorerSettings(root, {
      showHiddenFiles: false,
      shownHiddenPaths: ['.claude', '.claude', 'docs/.draft.md', '../escape', 42]
    })
    assert.deepEqual(settings.readExplorerSettings(root), {
      showHiddenFiles: false,
      shownHiddenPaths: ['.claude', 'docs/.draft.md'],
      watchMode: 'native',
      excludePatterns: [],
      respectGitignore: false,
      dismissedFolderHints: [],
      deferredFolders: []
    })
    // Files written before the list existed keep working.
    writeFileSync(join(root, '.maek', 'explorer-settings.json'), '{"showHiddenFiles":true}')
    assert.deepEqual(settings.readExplorerSettings(root), {
      showHiddenFiles: true,
      shownHiddenPaths: [],
      watchMode: 'native',
      excludePatterns: [],
      respectGitignore: false,
      dismissedFolderHints: [],
      deferredFolders: []
    })
    writeFileSync(join(root, '.maek', 'explorer-settings.json'), '{broken')
    assert.deepEqual(settings.readExplorerSettings(root), hidden)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('scan skips dot entries only when hidden, fixed exclusions always', async () => {
  const root = fixture()
  try {
    const names = async (opts) =>
      (await scanDirectoryAsync(root, opts)).map((n) => n.id.slice(root.length + 1)).sort()
    assert.deepEqual(await names({ showHiddenFiles: true }), [
      '.cfg',
      '.cfg/inner.md',
      '.claude',
      '.hidden.md',
      '.maek',
      'docs',
      'docs/.draft.md',
      'docs/a.md'
    ])
    assert.deepEqual(await names({ showHiddenFiles: false }), ['docs', 'docs/a.md'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('scan honours an abort signal', async () => {
  const root = fixture()
  try {
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(scanDirectoryAsync(root, { signal: controller.signal }), {
      name: 'AbortError'
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('scan and watcher show only the picked hidden entries', async () => {
  const root = fixture()
  mkdirSync(join(root, '.claude', 'skills'))
  writeFileSync(join(root, '.claude', 'skills', 'a.md'), 'x')
  writeFileSync(join(root, '.claude', '.env'), 'x')
  try {
    const shownHiddenPaths = ['.claude', 'docs/.draft.md']
    const names = (await scanDirectoryAsync(root, { showHiddenFiles: false, shownHiddenPaths }))
      .map((n) => n.id.slice(root.length + 1))
      .sort()
    assert.deepEqual(names, [
      '.claude',
      '.claude/skills',
      '.claude/skills/a.md',
      'docs',
      'docs/.draft.md',
      'docs/a.md'
    ])
    const shown = new Set(shownHiddenPaths)
    assert.equal(
      settings.isHiddenWorkspacePath(root, join(root, '.claude/skills/a.md'), shown),
      false
    )
    assert.equal(settings.isHiddenWorkspacePath(root, join(root, '.claude/.env'), shown), true)
    assert.equal(settings.isHiddenWorkspacePath(root, join(root, '.maek/tabs.json'), shown), true)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('hidden entry listing skips fixed exclusions and opens shown folders', async () => {
  const root = fixture()
  writeFileSync(join(root, '.claude', '.env'), 'x')
  try {
    const list = async (shown) =>
      (await listHiddenEntries(root, shown)).entries.map((e) => `${e.path}${e.isDir ? '/' : ''}`)
    assert.deepEqual(await list([]), [
      '.cfg/',
      '.claude/',
      '.hidden.md',
      '.maek/',
      'docs/.draft.md'
    ])
    assert.ok((await list(['.claude'])).includes('.claude/.env'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('watch policy carries the hidden flag', () => {
  const metrics = { fileCount: 1, directoryCount: 1 }
  assert.equal(buildWatchPolicy('/w', metrics).showHiddenFiles, true)
  assert.equal(
    buildWatchPolicy('/w', metrics, undefined, { showHiddenFiles: false }).showHiddenFiles,
    false
  )
  assert.equal(
    buildWatchPolicy('/w', { fileCount: 9999, directoryCount: 9999 }, undefined, {
      showHiddenFiles: false
    }).showHiddenFiles,
    false
  )
})
