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

/** Slice a top-level function body so assertions cannot leak into neighbours. */
function functionBody(source, signature) {
  const start = source.indexOf(signature)
  assert.notEqual(start, -1, `expected to find ${signature}`)
  const end = source.indexOf('\n}\n', start)
  assert.notEqual(end, -1, `expected ${signature} to be a top-level function`)
  return source.slice(start, end)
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
  const mainSource = [
    'src/main/index.ts',
    'src/main/ipc/watcher.ts',
    'src/main/workspace/watching.ts'
  ]
    .map(read)
    .join('\n')
  const serviceSource = readExisting([
    'src/main/fs/watchService/index.ts',
    'src/main/fs/watchService/mainProcessWatchService.ts',
    'src/main/fs/watchService/utilityProcessWatchService.ts'
  ])

  expectNoMatch(
    mainSource,
    /const\s+windowWatchers\s*=\s*new\s+Map/,
    'the main process should not own raw watcher storage'
  )
  expectNoMatch(
    mainSource,
    /new\s+FileWatcher\s*\(/,
    'the main process should not instantiate FileWatcher directly'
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
  const sharedTypes = read('src/shared/types/watcher.ts')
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
  const source = readExisting(['src/main/ipc/files.ts', 'src/main/workspace/watching.ts'])

  expectMatch(source, /FILE_CREATE/)
  expectMatch(source, /FOLDER_CREATE/)
  expectMatch(source, /FILE_DELETE/)
  expectMatch(source, /FILE_MOVE/)
  expectMatch(source, /FILE_COPY/)
  expectMatch(source, /FILE_IMPORT/)
  expectMatch(source, /emitFileOperationChange|emitFileTreeChange|emitWorkspaceChange/)
})

test('watch scope does not follow editor content changes', () => {
  const source = read('src/renderer/features/explorer/hooks/useFileWatcher.ts')

  // Tab objects carry the editor body, so a `tabs` array dependency re-ran this
  // effect on every keystroke and rebuilt the whole watcher.
  expectNoMatch(
    source,
    /\}, \[[^\]]*\btabs\b[^\]]*\]\)/,
    'useFileWatcher must not depend on the tabs array; key on tab ids instead'
  )
  expectMatch(
    source,
    /useTabStore\(\(s\) => s\.tabs\.map\(\(tab\) => tab\.id\)\.join\(/,
    'expected the scope effect to subscribe to a value-stable tab id key'
  )
})

test('a scope update that changes no roots does not restart watchers', () => {
  const service = read('src/main/fs/watchService/index.ts')
  expectMatch(service, /sameRoots\(/, 'expected updateScope to short-circuit on unchanged roots')
  expectMatch(service, /appliedRoots/, 'expected the session to remember the roots it applied')

  const worker = read('src/main/workers/fileWatcherWorker.ts')
  // Closing every watcher on each scope update leaves the workspace unwatched
  // in the gap; reconciliation keeps unchanged roots alive.
  expectMatch(worker, /reconcileWatchers\(/, 'expected the worker to reconcile instead of restart')

  const updateScopeBody = functionBody(worker, 'async function updateScope')
  expectNoMatch(
    updateScopeBody,
    /closeSession\(/,
    'updateScope must not tear down the whole session'
  )
})

test('watcher lifecycle messages are serialized per session', () => {
  const worker = read('src/main/workers/fileWatcherWorker.ts')

  // closeSession deletes the session before its first await, so unserialized
  // updates arriving in that window used to find no session and silently drop
  // the newest policy.
  expectMatch(worker, /sessionQueues/, 'expected a per-session queue')
  expectMatch(worker, /enqueue\(sessionId, \(\) => updateScope\(/)
  expectNoMatch(
    worker,
    /void updateScope\(/,
    'updateScope must go through the queue, not a bare fire-and-forget call'
  )
})
