import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import test from 'node:test'

const repoRoot = process.cwd()

function read(path) {
  return readFileSync(join(repoRoot, path), 'utf8')
}

function exists(path) {
  return existsSync(join(repoRoot, path))
}

function readExisting(paths) {
  return paths.filter(exists).map(read).join('\n')
}

function expectMatch(source, pattern, message) {
  assert.equal(pattern.test(source), true, message ?? `expected source to match ${pattern}`)
}

function expectNoMatch(source, pattern, message) {
  assert.equal(pattern.test(source), false, message ?? `expected source not to match ${pattern}`)
}

test('watch policy defines reduced scope for large workspaces', () => {
  const policyPath = 'src/main/fs/watchPolicy.ts'
  assert.equal(exists(policyPath), true, 'expected src/main/fs/watchPolicy.ts to exist')

  const source = read(policyPath)
  expectMatch(source, /WatchMode/)
  expectMatch(source, /reduced/)
  expectMatch(source, /full/)
  expectMatch(source, /buildWatchPolicy|createWatchPolicy|resolveWatchPolicy/)
  expectMatch(source, /maxDepth|depth/)
  expectMatch(source, /openFilePaths|openFiles/)
  expectMatch(source, /databaseFolderPaths|databaseFolders/)
  expectMatch(source, /expandedFolderPaths|expandedFolders/)
  expectMatch(source, /watchedEntries|fileCount|directoryCount/)
})

test('main process delegates watcher lifecycle to a watch service', () => {
  const mainSource = read('src/main/index.ts')
  const serviceSource = readExisting([
    'src/main/fs/watchService/index.ts',
    'src/main/fs/watchService/mainProcessWatchService.ts',
    'src/main/fs/watchService/utilityProcessWatchService.ts'
  ])

  expectNoMatch(
    mainSource,
    /const\s+windowWatchers\s*=\s*new\s+Map/,
    'main/index.ts should not own raw watcher storage'
  )
  expectNoMatch(
    mainSource,
    /new\s+FileWatcher\s*\(/,
    'main/index.ts should not instantiate FileWatcher directly'
  )
  expectMatch(serviceSource, /start\w*Watch|start\(/)
  expectMatch(serviceSource, /update\w*Scope|updateScope/)
  expectMatch(serviceSource, /stop\w*Watch|stop\(/)
  expectMatch(serviceSource, /\b(sessionId|watchSessionId|watchGeneration)\b/)
})

test('watcher teardown is isolated in an Electron utility process', () => {
  const workerPath = 'src/main/workers/fileWatcherWorker.ts'
  assert.equal(exists(workerPath), true, 'expected src/main/workers/fileWatcherWorker.ts to exist')

  const source = readExisting([
    'src/main/fs/watchService/index.ts',
    'src/main/fs/watchService/utilityProcessWatchService.ts',
    'src/main/workers/fileWatcherWorker.ts'
  ])

  expectMatch(source, /utilityProcess\.fork/)
  expectMatch(source, /process\.parentPort/)
  expectMatch(source, /chokidar/)
  expectMatch(source, /postMessage/)
  expectMatch(source, /kill\(/)
  expectMatch(source, /closeTimeout|timeoutMs|STOP_TIMEOUT/)
})

test('watch events are session scoped so stale workspace events are ignored', () => {
  const sharedTypes = read('src/shared/types.ts')
  const fileChangeListMatch = sharedTypes.match(/export interface FileChangeList\s*\{[\s\S]*?\n\}/)
  assert.notEqual(fileChangeListMatch, null, 'expected FileChangeList interface to exist')
  const fileChangeListSource = fileChangeListMatch?.[0] ?? ''
  const serviceSource = readExisting([
    'src/main/fs/watchService/index.ts',
    'src/main/fs/watchService/mainProcessWatchService.ts',
    'src/main/fs/watchService/utilityProcessWatchService.ts',
    'src/renderer/features/explorer/stores/workspaceStore.ts'
  ])
  const source = `${fileChangeListSource}\n${serviceSource}`

  expectMatch(source, /\b(sessionId|watchSessionId|watchGeneration)\b/)
  expectMatch(source, /rootPath/)
  expectMatch(source, /Ignoring changes for different workspace|workspace mismatch|stale/i)
  expectMatch(source, /seq/)
})

test('reduced watcher scope still covers open files, databases, and expanded folders', () => {
  const source = readExisting([
    'src/renderer/features/explorer/hooks/useFileWatcher.ts',
    'src/renderer/features/explorer/hooks/useWatchScope.ts',
    'src/renderer/features/explorer/stores/watchScopeStore.ts',
    'src/renderer/features/explorer/components/FileTree.tsx',
    'src/renderer/features/editor/stores/tabStore.ts',
    'src/renderer/features/explorer/stores/workspaceStore.ts'
  ])

  expectMatch(source, /openFilePaths|openFiles|tabs/)
  expectMatch(source, /databaseFolderPaths|databaseFolders|databases/)
  expectMatch(source, /expandedFolderPaths|expandedFolders|onToggle|onOpen|onClose/)
  expectMatch(source, /updateWatchScope|updateScope/)
})

test('app-initiated file operations update the tree without relying only on watcher events', () => {
  const source = readExisting([
    'src/main/index.ts',
    'src/main/fs/fileOperationEvents.ts',
    'src/main/fs/watchService/mainProcessWatchService.ts'
  ])

  expectMatch(source, /FILE_CREATE/)
  expectMatch(source, /FOLDER_CREATE/)
  expectMatch(source, /FILE_DELETE/)
  expectMatch(source, /FILE_MOVE/)
  expectMatch(source, /FILE_COPY/)
  expectMatch(source, /FILE_IMPORT/)
  expectMatch(source, /emitFileOperationChange|emitFileTreeChange|emitWorkspaceChange/)
})
