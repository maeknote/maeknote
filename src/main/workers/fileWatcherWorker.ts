import chokidar, { type FSWatcher } from 'chokidar'
import type { Stats } from 'fs'
import { sep } from 'path'
import type { FileChangeType, RawFileEvent } from '../../shared/types'
import type { WatchPolicy } from '../fs/watchPolicy'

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
  | { type: 'error'; sessionId: string; error: string }

interface WorkerSession {
  sessionId: string
  rootPath: string
  policy: WatchPolicy
  watchers: FSWatcher[]
}

const IGNORED_SEGMENTS = new Set([
  'node_modules',
  '.git',
  '.DS_Store',
  'dist',
  'build',
  '.vscode',
  '.idea',
  '__pycache__',
  '.pytest_cache',
  '.next',
  '.nuxt',
  'coverage',
  '.turbo'
])

const parentPort = (process as NodeJS.Process & { parentPort?: ParentPort }).parentPort
const sessions = new Map<string, WorkerSession>()

if (!parentPort) {
  throw new Error('fileWatcherWorker requires process.parentPort')
}

function post(message: WorkerMessage): void {
  parentPort.postMessage(message)
}

function pathHasIgnoredSegment(path: string): boolean {
  const segments = sep === '/' ? path.split('/') : path.split(/[\\/]/)
  for (const seg of segments) {
    if (IGNORED_SEGMENTS.has(seg)) return true
  }
  return false
}

function createWatcher(
  sessionId: string,
  policy: WatchPolicy,
  path: string,
  depth?: number
): FSWatcher {
  const watcher = chokidar.watch(path, {
    ignored: (candidate: string, stats?: Stats) => {
      if (pathHasIgnoredSegment(candidate)) return true
      if (!stats) return false
      return !stats.isFile() && !stats.isDirectory()
    },
    persistent: true,
    ignoreInitial: true,
    awaitWriteFinish: {
      stabilityThreshold: 100,
      pollInterval: 50
    },
    usePolling: false,
    alwaysStat: false,
    depth
  })

  watcher
    .on('add', (eventPath) => pushEvent(sessionId, 'add', eventPath))
    .on('unlink', (eventPath) => pushEvent(sessionId, 'unlink', eventPath))
    .on('addDir', (eventPath) => pushEvent(sessionId, 'addDir', eventPath))
    .on('unlinkDir', (eventPath) => pushEvent(sessionId, 'unlinkDir', eventPath))
    .on('change', (eventPath) => post({ type: 'content-changed', sessionId, path: eventPath }))
    .on('ready', () => post({ type: 'ready', sessionId, rootPath: policy.rootPath }))
    .on('error', (error) =>
      post({
        type: 'error',
        sessionId,
        error: error instanceof Error ? error.message : String(error)
      })
    )

  return watcher
}

function pushEvent(sessionId: string, type: FileChangeType, path: string): void {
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
  for (const watcher of session.watchers) {
    const watched = watcher.getWatched()
    watchedDirectories += Object.keys(watched).length
    watchedEntries += Object.values(watched).reduce((total, entries) => total + entries.length, 0)
  }
  post({ type: 'metrics', sessionId, watchedDirectories, watchedEntries })
  await Promise.all(session.watchers.map((watcher) => watcher.close()))
  post({ type: 'stopped', sessionId, closeMs: Date.now() - startedAt })
}

async function startSession(
  sessionId: string,
  rootPath: string,
  policy: WatchPolicy
): Promise<void> {
  await closeSession(sessionId)
  const watchers = policy.roots.map((root) =>
    createWatcher(sessionId, policy, root.path, root.maxDepth)
  )
  sessions.set(sessionId, { sessionId, rootPath, policy, watchers })
  post({
    type: 'metrics',
    sessionId,
    watchedDirectories: 0,
    watchedEntries: policy.roots.length
  })
}

async function updateScope(sessionId: string, policy: WatchPolicy): Promise<void> {
  const existing = sessions.get(sessionId)
  if (!existing) return
  await closeSession(sessionId)
  await startSession(sessionId, existing.rootPath, policy)
}

parentPort.on('message', (event) => {
  const message = 'data' in event ? event.data : event
  if (message.type === 'start') {
    void startSession(message.sessionId, message.rootPath, message.policy)
    return
  }
  if (message.type === 'updateScope') {
    void updateScope(message.sessionId, message.policy)
    return
  }
  if (message.type === 'stop') {
    void closeSession(message.sessionId).then(() => process.exit(0))
    return
  }
  if (message.type === 'shutdown') {
    void Promise.all(Array.from(sessions.keys()).map(closeSession)).then(() => process.exit(0))
  }
})
