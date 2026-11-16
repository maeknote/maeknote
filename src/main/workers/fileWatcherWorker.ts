import { getExcludeMatcher } from '../fs/excludeMatcher'
import chokidar, { type FSWatcher } from 'chokidar'
import type { Stats } from 'fs'
import { join, sep } from 'path'
import type { FileChangeType, RawFileEvent } from '../../shared/types'
import type { WatchPolicy } from '../fs/watchPolicy'
import { reconcileWatchers, rootKey, WatcherRegistry } from '../fs/watchRoots'
import { HEAVY_DIRECTORY_NAMES, isAtomicTempName } from '../fs/ignorePatterns'
import { isHiddenWorkspacePath } from '../fs/explorerSettings'

type ParentPort = {
  on: (event: 'message', listener: (event: ParentMessage | { data: ParentMessage }) => void) => void
  postMessage: (message: WorkerMessage) => void
}

type ParentMessage =
  | { type: 'start'; sessionId: string; rootPath: string; policy: WatchPolicy }
  | { type: 'updateScope'; sessionId: string; policy: WatchPolicy }
  | { type: 'stop'; sessionId: string; traceId?: string | null; reason?: string }
  | { type: 'shutdown' }

type WorkerMessage =
  | { type: 'raw-event'; sessionId: string; event: RawFileEvent }
  | { type: 'content-changed'; sessionId: string; path: string }
  | { type: 'ready'; sessionId: string; rootPath: string }
  | { type: 'stopped'; sessionId: string; closeMs: number }
  | { type: 'metrics'; sessionId: string; watchedDirectories: number; watchedEntries: number }
  | { type: 'error'; sessionId: string; error: string; rootPath?: string }

interface WorkerSession {
  sessionId: string
  rootPath: string
  policy: WatchPolicy
  /** Watchers keyed by root identity so unchanged roots survive a scope change. */
  watchers: Map<string, FSWatcher>
}

const IGNORED_SEGMENTS = new Set<string>([...HEAVY_DIRECTORY_NAMES, '.DS_Store'])

const parentPort = (process as NodeJS.Process & { parentPort?: ParentPort }).parentPort
const sessions = new Map<string, WorkerSession>()
const registry = new WatcherRegistry<FSWatcher>()
const readyWatchers = new WeakSet<FSWatcher>()

// Serialize lifecycle changes across sessions so a final close completes before
// another session creates a watcher on the same path.
let lifecycleQueue: Promise<unknown> = Promise.resolve()
const sessionQueues = new Map<string, Promise<unknown>>()
function enqueue(sessionId: string, task: () => Promise<void>): void {
  const previous = sessionQueues.get(sessionId) ?? Promise.resolve()
  const next = lifecycleQueue
    .then(() => previous)
    .then(task)
    .catch((error) => {
      post({
        type: 'error',
        sessionId,
        error: error instanceof Error ? error.message : String(error)
      })
    })
  lifecycleQueue = next
  sessionQueues.set(sessionId, next)
  void next.then(() => {
    if (sessionQueues.get(sessionId) === next) sessionQueues.delete(sessionId)
  })
}

if (!parentPort) {
  throw new Error('fileWatcherWorker requires process.parentPort')
}

function post(message: WorkerMessage): void {
  parentPort.postMessage(message)
}

function pathHasIgnoredSegment(path: string): boolean {
  const segments = sep === '/' ? path.split('/') : path.split(/[\\/]/)
  for (const seg of segments) {
    if (IGNORED_SEGMENTS.has(seg) || isAtomicTempName(seg)) return true
  }
  return false
}

const shownHiddenSets = new WeakMap<WatchPolicy, ReadonlySet<string>>()

function shownHiddenSet(policy: WatchPolicy): ReadonlySet<string> {
  let set = shownHiddenSets.get(policy)
  if (!set) {
    set = new Set(policy.shownHiddenPaths ?? [])
    shownHiddenSets.set(policy, set)
  }
  return set
}

/** Dot paths are dropped when the workspace hides them (read from the live policy). */
function isHiddenForSession(sessionId: string, fallback: WatchPolicy, path: string): boolean {
  const policy = sessions.get(sessionId)?.policy ?? fallback
  if (policy.showHiddenFiles !== false) return false
  return isHiddenWorkspacePath(policy.rootPath, path, shownHiddenSet(policy))
}

/**
 * Deferred folders per workspace root, from the newest policy. Watchers are
 * shared and outlive the policy that created them, so `ignored` reads this.
 */
const deferredByRoot = new Map<string, string[]>()

/**
 * Inside a folder read only when opened, and not watched from within it. A
 * watcher rooted inside the folder (an open file, an expanded subfolder) or
 * at it watches as usual.
 */
function isDeferredContent(rootPath: string, watchedPath: string, candidate: string): boolean {
  for (const folder of deferredByRoot.get(rootPath) ?? []) {
    if (!candidate.startsWith(folder + sep)) continue
    if (watchedPath === folder || watchedPath.startsWith(folder + sep)) continue
    return true
  }
  return false
}

function createWatcher(policy: WatchPolicy, path: string, depth?: number): FSWatcher {
  const excluded = getExcludeMatcher(policy.rootPath)
  const watcher = chokidar.watch(path, {
    ignored: (candidate: string, stats?: Stats) => {
      if (pathHasIgnoredSegment(candidate)) return true
      if (isDeferredContent(policy.rootPath, path, candidate)) return true
      if (!candidate.endsWith('/.gitignore') && excluded(candidate, stats?.isDirectory() ?? false))
        return true
      if (!stats) return false
      return !stats.isFile() && !stats.isDirectory() && !stats.isSymbolicLink()
    },
    persistent: true,
    ignoreInitial: true,
    awaitWriteFinish: {
      stabilityThreshold: 100,
      pollInterval: 50
    },
    followSymlinks: false,
    usePolling: policy.watchMode === 'polling',
    interval: 2000,
    binaryInterval: 5000,
    alwaysStat: false,
    depth
  })

  const subscribers = (): string[] =>
    Array.from(
      registry.entries.get(rootKey({ path, maxDepth: depth, kind: 'workspace-root' }))?.sessions ??
        []
    )
  watcher
    .on('add', (eventPath) =>
      subscribers().forEach((id) => pushEvent(id, policy, 'add', eventPath))
    )
    .on('unlink', (eventPath) =>
      subscribers().forEach((id) => pushEvent(id, policy, 'unlink', eventPath))
    )
    .on('addDir', (eventPath) =>
      subscribers().forEach((id) => pushEvent(id, policy, 'addDir', eventPath))
    )
    .on('unlinkDir', (eventPath) =>
      subscribers().forEach((id) => pushEvent(id, policy, 'unlinkDir', eventPath))
    )
    .on('change', (eventPath) => {
      for (const sessionId of subscribers()) {
        if (!eventPath.endsWith('/.gitignore') && isHiddenForSession(sessionId, policy, eventPath))
          continue
        post({ type: 'content-changed', sessionId, path: eventPath })
      }
    })
    .on('ready', () => {
      readyWatchers.add(watcher)
      for (const sessionId of subscribers()) post({ type: 'ready', sessionId, rootPath: path })
    })
    .on('error', (error) => {
      for (const sessionId of subscribers())
        post({
          type: 'error',
          sessionId,
          rootPath: path,
          error: error instanceof Error ? error.message : String(error)
        })
    })

  return watcher
}

function pushEvent(
  sessionId: string,
  policy: WatchPolicy,
  type: FileChangeType,
  path: string
): void {
  if (path.endsWith('/.gitignore')) post({ type: 'content-changed', sessionId, path })
  if (isHiddenForSession(sessionId, policy, path)) return
  post({
    type: 'raw-event',
    sessionId,
    event: {
      type,
      path,
      timestamp: Date.now()
    }
  })
}

async function closeSession(sessionId: string): Promise<void> {
  const session = sessions.get(sessionId)
  if (!session) return
  sessions.delete(sessionId)

  const startedAt = Date.now()
  let watchedDirectories = 0
  let watchedEntries = 0
  const watchers = Array.from(session.watchers.values())
  for (const watcher of watchers) {
    const watched = watcher.getWatched()
    watchedDirectories += Object.keys(watched).length
    watchedEntries += Object.values(watched).reduce((total, entries) => total + entries.length, 0)
  }
  post({ type: 'metrics', sessionId, watchedDirectories, watchedEntries })
  await Promise.all(
    Array.from(session.watchers.keys(), (key) => registry.release(sessionId, key)?.close())
  )
  post({ type: 'stopped', sessionId, closeMs: Date.now() - startedAt })
}

/**
 * Bring the session's watchers in line with `policy`.
 *
 * Roots that are unchanged keep their existing watcher, so a scope update never
 * leaves the workspace unwatched. The session is registered before any `await`
 * so concurrent messages always observe a live session.
 */
async function applyPolicy(
  sessionId: string,
  rootPath: string,
  policy: WatchPolicy
): Promise<void> {
  const existing = sessions.get(sessionId)
  deferredByRoot.set(
    policy.rootPath,
    (policy.deferredFolders ?? []).map((folder) => join(policy.rootPath, ...folder.split('/')))
  )
  const { next } = reconcileWatchers(
    existing?.watchers ?? new Map<string, FSWatcher>(),
    policy.roots,
    (root) =>
      registry.acquire(sessionId, root, () => createWatcher(policy, root.path, root.maxDepth))
  )
  sessions.set(sessionId, { sessionId, rootPath, policy, watchers: next })
  for (const root of policy.roots) {
    const watcher = next.get(rootKey(root))
    if (watcher && readyWatchers.has(watcher))
      post({ type: 'ready', sessionId, rootPath: root.path })
  }
  const retired = Array.from(existing?.watchers.keys() ?? []).filter((key) => !next.has(key))
  await Promise.all(retired.map((key) => registry.release(sessionId, key)?.close()))

  post({
    type: 'metrics',
    sessionId,
    watchedDirectories: 0,
    watchedEntries: next.size
  })
}

async function startSession(
  sessionId: string,
  rootPath: string,
  policy: WatchPolicy
): Promise<void> {
  await closeSession(sessionId)
  await applyPolicy(sessionId, rootPath, policy)
}

async function updateScope(sessionId: string, policy: WatchPolicy): Promise<void> {
  const existing = sessions.get(sessionId)
  if (!existing) return
  await applyPolicy(sessionId, existing.rootPath, policy)
}

parentPort.on('message', (event) => {
  const message = 'data' in event ? event.data : event
  if (message.type === 'start') {
    const { sessionId, rootPath, policy } = message
    enqueue(sessionId, () => startSession(sessionId, rootPath, policy))
    return
  }
  if (message.type === 'updateScope') {
    const { sessionId, policy } = message
    enqueue(sessionId, () => updateScope(sessionId, policy))
    return
  }
  if (message.type === 'stop') {
    // One worker serves every window on the same root, so stopping a session
    // only closes its watchers. The main process sends `shutdown` once the
    // last session is gone.
    const { sessionId } = message
    enqueue(sessionId, () => closeSession(sessionId))
    return
  }
  if (message.type === 'shutdown') {
    enqueue('shutdown', async () => {
      await Promise.all(Array.from(sessions.keys()).map(closeSession))
      process.exit(0)
    })
  }
})
