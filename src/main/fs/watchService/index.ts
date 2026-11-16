import { getExcludeMatcher } from '../excludeMatcher'
import { ThrottledEmitter } from '../throttledEmitter'
import { join } from 'path'
import { utilityProcess, type WebContents, type UtilityProcess } from 'electron'
import { statSync, lstatSync, existsSync, accessSync, constants } from 'fs'
import { basename, dirname } from 'path'
import { EventDam } from '../eventDam'
import type {
  FileChange,
  FileChangeList,
  FileNode,
  RawFileEvent,
  WatchScope,
  WatchStatusEvent
} from '../../../shared/types'
import {
  buildWatchPolicy,
  DEFAULT_WATCH_SCOPE,
  type WatchRoot,
  type WatchWorkspaceMetrics
} from '../watchPolicy'
import { sameRoots } from '../watchRoots'
import { readExplorerSettings } from '../explorerSettings'

interface WatchCallbacks {
  onTreeChanges: (changes: FileChangeList) => void
  onContentChanged: (filePath: string) => void
  onStatus?: (status: WatchStatusEvent['status'], degradedRoots?: string[]) => void
}

export interface WatchServiceOptions {
  /** Wait before each restart after a crash; its length caps the attempts. */
  restartDelaysMs?: number[]
  /** Crashes older than this no longer count toward the cap. */
  crashWindowMs?: number
  /** Quiet period after the restarted watcher reports ready. */
  resyncDelayMs?: number
  /** Existence check for the workspace root (injectable for tests). */
  pathExists?: (path: string) => boolean
  /** Time allowed for each watch root to report ready. */
  readyTimeoutMs?: number
  /** How often to poll for a missing root's return. */
  rootPollIntervalMs?: number
}

const DEFAULT_RESTART_DELAYS_MS = [1000, 2000, 4000, 8000]
const DEFAULT_CRASH_WINDOW_MS = 60_000
const DEFAULT_RESYNC_DELAY_MS = 250
const DEFAULT_ROOT_POLL_INTERVAL_MS = 5000

type WorkerMessage =
  | { type: 'raw-event'; sessionId: string; event: RawFileEvent }
  | { type: 'content-changed'; sessionId: string; path: string }
  | { type: 'ready'; sessionId: string; rootPath: string }
  | { type: 'stopped'; sessionId: string; closeMs: number }
  | { type: 'metrics'; sessionId: string; watchedDirectories: number; watchedEntries: number }
  | { type: 'error'; sessionId: string; error: string; rootPath?: string }

/**
 * One utility process per workspace root, shared by every window on that
 * root. Each window keeps its own session (and its own focused scope) inside
 * the worker; the process exits when its last session stops.
 */
interface WatchWorker {
  rootPath: string
  child: UtilityProcess
  spawned: boolean
  /** Set once the process is gone; messages to it are dropped. */
  exited: boolean
  /** Messages posted before the process finished spawning. */
  queue: unknown[]
  lastError?: string
  sessionIds: Set<string>
}

interface WatchSession {
  windowId: number
  sessionId: string
  rootPath: string
  worker: WatchWorker
  child: UtilityProcess
  webContents: WebContents
  dam: EventDam
  callbacks: WatchCallbacks
  metrics: WatchWorkspaceMetrics
  scope: WatchScope
  /** Roots last handed to the worker, used to skip no-op scope updates. */
  appliedRoots: WatchRoot[]
  seq: number
  /** Restarts gave up; the session stays so the window keeps its root. */
  failed: boolean
  /** Restarted after a crash; tell the renderer once the watcher is ready. */
  resyncPending: boolean
  resyncTimer: NodeJS.Timeout | null
  /** The workspace root folder disappeared; watching is paused and polling. */
  rootMissing: boolean
  rootPollTimer: NodeJS.Timeout | null
  emitter: ThrottledEmitter
  overflowTimer: NodeJS.Timeout | null
  overflowPending: boolean
  degraded: boolean
  degradedRoots: Set<string>
  readyRoots: Set<string>
  readyTimers: Map<string, NodeJS.Timeout>
  ignoreTimer: NodeJS.Timeout | null
}

const STOP_TIMEOUT_MS = 5000

export class UtilityProcessWatchService {
  private sessions = new Map<number, WatchSession>()
  private workers = new Map<string, WatchWorker>()
  private sessionSeq = 0
  /** Recent unexpected exits per root, for the restart cap. */
  private crashTimes = new Map<string, number[]>()
  private restartTimers = new Map<string, NodeJS.Timeout>()
  private readonly restartDelaysMs: number[]
  private readonly crashWindowMs: number
  private readonly resyncDelayMs: number
  private readonly pathExists: (path: string) => boolean
  private readonly readyTimeoutMs: number
  private readonly rootPollIntervalMs: number

  constructor(
    private readonly getMetrics: (rootPath: string) => WatchWorkspaceMetrics,
    options: WatchServiceOptions = {}
  ) {
    this.readyTimeoutMs = options.readyTimeoutMs ?? 10_000
    this.restartDelaysMs = options.restartDelaysMs ?? DEFAULT_RESTART_DELAYS_MS
    this.crashWindowMs = options.crashWindowMs ?? DEFAULT_CRASH_WINDOW_MS
    this.resyncDelayMs = options.resyncDelayMs ?? DEFAULT_RESYNC_DELAY_MS
    this.pathExists =
      options.pathExists ??
      ((path) => {
        try {
          accessSync(path, constants.R_OK | constants.X_OK)
          return statSync(path).isDirectory()
        } catch {
          return false
        }
      })
    this.rootPollIntervalMs = options.rootPollIntervalMs ?? DEFAULT_ROOT_POLL_INTERVAL_MS
  }

  checkRootAvailable(windowId: number): boolean {
    const session = this.sessions.get(windowId)
    if (!session) return true
    if (session.rootMissing) return false
    if (this.pathExists(session.rootPath)) return true
    this.handleRootMissing(session)
    return false
  }

  getRootPath(windowId: number): string | null {
    return this.sessions.get(windowId)?.rootPath ?? null
  }

  start(
    windowId: number,
    webContents: WebContents,
    rootPath: string,
    callbacks: WatchCallbacks
  ): string {
    this.stop(windowId, {
      traceId: `implicit-stop-before-start-${Date.now()}`,
      reason: 'startWatching-replaces-existing',
      expectedRootPath: this.getRootPath(windowId)
    })

    const sessionId = `watch-${windowId}-${++this.sessionSeq}-${Date.now()}`
    const metrics = this.getMetrics(rootPath)
    const scope = DEFAULT_WATCH_SCOPE
    const policy = buildWatchPolicy(rootPath, metrics, scope, readExplorerSettings(rootPath))
    const worker = this.acquireWorker(rootPath)
    const child = worker.child
    worker.sessionIds.add(sessionId)

    const session: WatchSession = {
      windowId,
      sessionId,
      rootPath,
      worker,
      child,
      webContents,
      dam: new EventDam(
        rootPath,
        (changes) => {
          const current = this.sessions.get(windowId)
          if (!current || current.sessionId !== sessionId || current.overflowPending) return
          // A batch of deletes while the root no longer exists means the root
          // folder itself was moved/renamed/unmounted. Pause and poll instead of
          // forwarding deletes that would empty the tree.
          if (
            !current.rootMissing &&
            changes.changes.some((c) => c.op === 'delete') &&
            !this.pathExists(current.rootPath)
          ) {
            this.handleRootMissing(current)
            return
          }
          if (!current.rootMissing) current.emitter.push(changes.changes)
        },
        { onOverflow: () => this.scheduleOverflow(session) }
      ),
      callbacks,
      metrics,
      scope,
      appliedRoots: policy.roots,
      seq: 0,
      failed: false,
      resyncPending: false,
      resyncTimer: null,
      rootMissing: false,
      rootPollTimer: null,
      emitter: new ThrottledEmitter({
        emit: (changes) => {
          const current = this.sessions.get(windowId)
          if (!current || current.sessionId !== sessionId || current.rootMissing) return
          callbacks.onTreeChanges({
            rootPath,
            changes,
            sessionId,
            seq: ++current.seq,
            origin: 'watcher'
          })
        },
        onOverflow: () => this.scheduleOverflow(session),
        onBusy: (busy) => callbacks.onStatus?.(busy ? 'busy' : 'idle')
      }),
      overflowTimer: null,
      overflowPending: false,
      degraded: false,
      degradedRoots: new Set(),
      readyRoots: new Set(),
      readyTimers: new Map(),
      ignoreTimer: null
    }

    this.post(worker, { type: 'start', sessionId, rootPath, policy })

    this.sessions.set(windowId, session)
    this.trackReady(session)

    return sessionId
  }

  updateScope(windowId: number, scope: WatchScope): boolean {
    const session = this.sessions.get(windowId)
    if (!session) return false
    session.scope = scope
    if (session.rootMissing) return true
    const policy = buildWatchPolicy(session.rootPath, session.metrics, scope, {
      ...readExplorerSettings(session.rootPath),
      forceReduced: session.degraded
    })
    // Restarting watchers drops every event in the gap, so only pay that cost
    // when the roots actually differ.
    if (sameRoots(session.appliedRoots, policy.roots)) return true
    session.appliedRoots = policy.roots
    this.post(session.worker, { type: 'updateScope', sessionId: session.sessionId, policy })
    this.trackReady(session)
    return true
  }

  /**
   * Re-applies `.maek/explorer-settings.json` to every session on `rootPath`.
   * Watchers are recreated so hidden folders stop (or start) being watched.
   * Returns the window ids whose watcher was restarted.
   */
  applyExplorerSettings(rootPath: string): number[] {
    const restarted: number[] = []
    for (const session of this.sessions.values()) {
      if (session.rootPath !== rootPath || session.rootMissing) continue
      const policy = buildWatchPolicy(session.rootPath, session.metrics, session.scope, {
        ...readExplorerSettings(session.rootPath),
        forceReduced: session.degraded
      })
      session.appliedRoots = policy.roots
      this.post(session.worker, {
        type: 'start',
        sessionId: session.sessionId,
        rootPath: session.rootPath,
        policy
      })
      session.readyRoots.clear()
      this.trackReady(session)
      restarted.push(session.windowId)
    }
    return restarted
  }

  stop(
    windowId: number,
    meta: {
      traceId?: string
      reason?: string
      expectedRootPath?: string | null
      forceKill?: boolean
    } = {}
  ): void {
    const session = this.sessions.get(windowId)
    if (!session) {
      return
    }

    this.sessions.delete(windowId)
    session.dam.destroy()
    this.clearPending(session)
    if (session.resyncTimer) clearTimeout(session.resyncTimer)
    if (session.rootPollTimer) clearTimeout(session.rootPollTimer)
    const { worker } = session
    worker.sessionIds.delete(session.sessionId)
    this.post(worker, {
      type: 'stop',
      sessionId: session.sessionId,
      traceId: meta.traceId ?? null,
      reason: meta.reason ?? 'unknown'
    })

    // Other windows still use this root's worker (even on a force stop: the
    // last window's stop, e.g. stopAll at quit, releases it).
    if (worker.sessionIds.size > 0) return
    this.releaseWorker(worker, meta, windowId)
  }

  /** Scope and workspace window count for missed-event diagnostics. */
  getDiagnosticContext(windowId: number): { watchMode: string; windowCount: number } {
    const session = this.sessions.get(windowId)
    return {
      watchMode: session
        ? buildWatchPolicy(
            session.rootPath,
            session.metrics,
            session.scope,
            readExplorerSettings(session.rootPath)
          ).mode
        : 'stopped',
      windowCount: Array.from(this.sessions.values()).filter(
        (other) => other.rootPath === session?.rootPath
      ).length
    }
  }

  /** Number of watcher processes and window sessions (diagnostics/tests). */
  getStats(): { workers: number; sessions: number } {
    return { workers: this.workers.size, sessions: this.sessions.size }
  }

  private acquireWorker(rootPath: string): WatchWorker {
    const existing = this.workers.get(rootPath)
    if (existing) return existing

    const child = utilityProcess.fork(this.getWorkerPath(), [], {
      serviceName: 'Maek Note File Watcher',
      stdio: 'pipe'
    })
    const worker: WatchWorker = {
      rootPath,
      child,
      spawned: false,
      exited: false,
      queue: [],
      sessionIds: new Set()
    }

    child.on('message', (message) => this.handleWorkerMessage(message as WorkerMessage))
    child.on('exit', (code) => {
      worker.exited = true
      worker.queue.length = 0
      if (this.workers.get(rootPath) === worker) this.workers.delete(rootPath)
      // Every intentional exit (stop, shutdown, force kill) removes its
      // sessions first, so sessions still bound here mean a crash.
      const orphaned = Array.from(this.sessions.values()).filter((s) => s.worker === worker)
      if (orphaned.length > 0) this.handleCrash(rootPath, orphaned, code)
    })
    child.on('spawn', () => {
      worker.spawned = true
      for (const message of worker.queue.splice(0)) child.postMessage(message)
    })
    child.stdout?.on('data', (chunk) => process.stdout.write(chunk))
    child.stderr?.on('data', (chunk) => process.stderr.write(chunk))

    this.workers.set(rootPath, worker)
    return worker
  }

  private post(worker: WatchWorker, message: unknown): void {
    if (worker.exited) return
    if (worker.spawned) worker.child.postMessage(message)
    else worker.queue.push(message)
  }

  /**
   * Schedules a restart for the sessions a crashed worker left behind, backing
   * off between attempts. Past the cap the sessions are marked failed and the
   * renderer is told live updates stopped.
   */
  private handleCrash(rootPath: string, orphaned: WatchSession[], code: number): void {
    if (orphaned.every((session) => session.rootMissing)) return
    if (classifyWatcherError(orphaned[0]?.worker.lastError ?? '') === 'exhausted') {
      for (const session of orphaned) {
        session.failed = true
        session.callbacks.onStatus?.('stopped')
      }
      return
    }
    const now = Date.now()
    const recent = (this.crashTimes.get(rootPath) ?? []).filter(
      (time) => now - time < this.crashWindowMs
    )
    recent.push(now)
    this.crashTimes.set(rootPath, recent)
    const attempt = recent.length - 1

    console.warn('[FileWatcher] worker exited unexpectedly:', {
      rootPath,
      code,
      sessions: orphaned.length,
      attempt
    })

    for (const session of orphaned) session.dam.flush()

    if (attempt >= this.restartDelaysMs.length) {
      console.error('[FileWatcher] giving up after repeated crashes:', rootPath)
      for (const session of orphaned) {
        session.failed = true
        session.callbacks.onStatus?.('stopped')
      }
      return
    }

    if (this.restartTimers.has(rootPath)) return
    const timer = setTimeout(() => {
      this.restartTimers.delete(rootPath)
      this.restart(rootPath)
    }, this.restartDelaysMs[attempt])
    this.restartTimers.set(rootPath, timer)
  }

  /** Rebinds every session whose worker died onto a fresh worker. */
  private restart(rootPath: string): void {
    const stranded = Array.from(this.sessions.values()).filter(
      (session) =>
        session.rootPath === rootPath &&
        session.worker.exited &&
        !session.failed &&
        !session.rootMissing
    )
    if (stranded.length === 0) return

    const worker = this.acquireWorker(rootPath)
    for (const session of stranded) {
      // Same session id: the new worker has no state, and keeping the id keeps
      // the renderer's seq cursor valid.
      session.worker = worker
      session.child = worker.child
      worker.sessionIds.add(session.sessionId)
      const policy = buildWatchPolicy(session.rootPath, session.metrics, session.scope, {
        ...readExplorerSettings(session.rootPath),
        forceReduced: session.degraded
      })
      session.appliedRoots = policy.roots
      session.readyRoots.clear()
      this.trackReady(session)
      session.resyncPending = true
      this.post(worker, {
        type: 'start',
        sessionId: session.sessionId,
        rootPath: session.rootPath,
        policy
      })
    }
  }

  /**
   * Restarts a window's watcher after restarts gave up (manual refresh).
   * Returns whether a restart was started.
   */
  retryFailed(windowId: number): boolean {
    const session = this.sessions.get(windowId)
    if (!session?.failed) return false
    this.crashTimes.delete(session.rootPath)
    for (const candidate of this.sessions.values()) {
      if (candidate.rootPath === session.rootPath) candidate.failed = false
    }
    this.restart(session.rootPath)
    return true
  }

  private scheduleResync(session: WatchSession): void {
    if (session.resyncTimer) clearTimeout(session.resyncTimer)
    // Reduced mode starts one watcher per root and each reports ready; wait
    // for them to settle so the renderer rescans once.
    session.resyncTimer = setTimeout(() => {
      session.resyncTimer = null
      if (this.sessions.get(session.windowId) !== session || !session.resyncPending) return
      session.resyncPending = false
      session.callbacks.onStatus?.('recovered')
    }, this.resyncDelayMs)
  }

  /**
   * The workspace root folder disappeared (moved, renamed, or on a
   * disconnected drive). Drop the buffered events, stop the worker session,
   * tell the renderer, and poll for the root's return.
   */
  private handleRootMissing(session: WatchSession): void {
    if (session.rootMissing) return
    session.rootMissing = true
    session.dam.destroy()
    this.clearPending(session)
    this.post(session.worker, {
      type: 'stop',
      sessionId: session.sessionId,
      traceId: null,
      reason: 'root-missing'
    })
    session.callbacks.onStatus?.('rootMissing')
    this.pollRootReturn(session)
  }

  /** Poll until a missing root returns, then re-start watching and resync. */
  private pollRootReturn(session: WatchSession): void {
    if (session.rootPollTimer) clearTimeout(session.rootPollTimer)
    session.rootPollTimer = setTimeout(() => {
      session.rootPollTimer = null
      // Window closed or root switched while polling.
      if (this.sessions.get(session.windowId) !== session) return
      if (!this.pathExists(session.rootPath)) {
        this.pollRootReturn(session)
        return
      }
      // Root is back: re-start the worker session with a fresh policy and tell
      // the renderer to rescan.
      session.rootMissing = false
      if (session.worker.exited) {
        const worker = this.acquireWorker(session.rootPath)
        session.worker = worker
        session.child = worker.child
        worker.sessionIds.add(session.sessionId)
      }
      session.failed = false
      const policy = buildWatchPolicy(session.rootPath, session.metrics, session.scope, {
        ...readExplorerSettings(session.rootPath),
        forceReduced: session.degraded
      })
      session.appliedRoots = policy.roots
      this.post(session.worker, {
        type: 'start',
        sessionId: session.sessionId,
        rootPath: session.rootPath,
        policy
      })
      this.trackReady(session)
      session.callbacks.onStatus?.('rootRestored')
    }, this.rootPollIntervalMs)
    session.rootPollTimer.unref?.()
  }

  private releaseWorker(
    worker: WatchWorker,
    meta: { traceId?: string; reason?: string; forceKill?: boolean },
    windowId: number
  ): void {
    // A new window on this root forks a fresh worker instead of reusing one
    // that is shutting down.
    if (this.workers.get(worker.rootPath) === worker) this.workers.delete(worker.rootPath)
    if (worker.exited) return
    if (meta.forceKill) {
      worker.child.kill()
      return
    }
    this.post(worker, { type: 'shutdown' })
    const stopTimer = setTimeout(() => {
      console.warn('[FileWatcher] close timeout, killing worker:', {
        traceId: meta.traceId ?? null,
        reason: meta.reason ?? 'unknown',
        windowId,
        rootPath: worker.rootPath,
        closeTimeoutMs: STOP_TIMEOUT_MS
      })
      worker.child.kill()
    }, STOP_TIMEOUT_MS)
    worker.child.once('exit', () => clearTimeout(stopTimer))
  }

  stopAll(meta: { traceId?: string; reason?: string; forceKill?: boolean } = {}): void {
    for (const timer of this.restartTimers.values()) clearTimeout(timer)
    this.restartTimers.clear()
    for (const windowId of Array.from(this.sessions.keys())) {
      this.stop(windowId, meta)
    }
  }

  emitFileOperationChange(windowId: number, changes: FileChange[]): void {
    const session = this.sessions.get(windowId)
    if (!session || changes.length === 0 || session.webContents.isDestroyed()) return
    const excluded = getExcludeMatcher(session.rootPath)
    const visibleChanges = changes.filter(
      (change) =>
        change.op !== 'add' || !change.node || !excluded(change.node.id, change.node.isDir)
    )
    session.emitter.discardPaths(changes.flatMap((change) => change.path ?? change.node?.id ?? []))
    const payload: FileChangeList = {
      rootPath: session.rootPath,
      sessionId: session.sessionId,
      seq: ++session.seq,
      changes: visibleChanges,
      origin: 'operation'
    }
    session.callbacks.onTreeChanges(payload)
  }

  emitFileTreeChange(windowId: number, change: FileChange): void {
    this.emitFileOperationChange(windowId, [change])
  }

  createFileNode(rootPath: string, filePath: string): FileNode | null {
    if (!existsSync(filePath)) return null
    const stat = statSync(filePath)
    const parent = dirname(filePath)
    return {
      id: filePath,
      name: basename(filePath),
      parent: parent === rootPath ? null : parent,
      isDir: stat.isDirectory(),
      ...(lstatSync(filePath).isSymbolicLink() ? { isSymlink: true } : {})
    }
  }

  private handleWorkerMessage(message: WorkerMessage): void {
    let session: WatchSession | undefined
    for (const candidate of this.sessions.values()) {
      if (candidate.sessionId === message.sessionId) {
        session = candidate
        break
      }
    }
    if (!session) return

    if (session.rootMissing) return
    switch (message.type) {
      case 'raw-event':
        // A direct unlinkDir of the workspace root means the root folder was
        // removed/moved. Pause and poll rather than letting the delete cascade
        // empty the tree.
        if (
          message.event.type === 'unlinkDir' &&
          message.event.path === session.rootPath &&
          !session.rootMissing &&
          !this.pathExists(session.rootPath)
        ) {
          this.handleRootMissing(session)
          return
        }
        if (session.overflowPending) {
          this.scheduleOverflow(session)
          return
        }
        if (basename(message.event.path) === '.gitignore') this.scheduleIgnoreRefresh(session)
        session.dam.push(message.event)
        return
      case 'content-changed':
        if (session.overflowPending) this.scheduleOverflow(session)
        if (basename(message.path) === '.gitignore') this.scheduleIgnoreRefresh(session)
        session.callbacks.onContentChanged(message.path)
        return
      case 'ready':
        session.readyRoots.add(message.rootPath)
        if (session.readyTimers.has(message.rootPath)) {
          clearTimeout(session.readyTimers.get(message.rootPath))
          session.readyTimers.delete(message.rootPath)
        }
        if (session.resyncPending) this.scheduleResync(session)
        return
      case 'metrics':
        return
      case 'stopped':
        return
      case 'error':
        console.error('[FileWatcher] Error:', message.error)
        session.worker.lastError = message.error
        if (classifyWatcherError(message.error) === 'exhausted' && !session.degraded) {
          session.degraded = true
          const policy = buildWatchPolicy(session.rootPath, session.metrics, session.scope, {
            ...readExplorerSettings(session.rootPath),
            forceReduced: true
          })
          session.appliedRoots = policy.roots
          this.post(session.worker, { type: 'updateScope', sessionId: session.sessionId, policy })
          this.trackReady(session)
          session.callbacks.onStatus?.('degraded', [...session.degradedRoots])
        } else if (classifyWatcherError(message.error) !== 'exhausted' && message.rootPath)
          this.markDegradedRoot(session, message.rootPath)
        return
    }
  }

  private clearPending(session: WatchSession): void {
    if (session.resyncTimer) clearTimeout(session.resyncTimer)
    session.resyncTimer = null
    session.emitter.clear()
    session.emitter.resume()
    session.overflowPending = false
    for (const timer of session.readyTimers.values()) clearTimeout(timer)
    session.readyTimers.clear()
    session.readyRoots.clear()
    if (session.overflowTimer) clearTimeout(session.overflowTimer)
    if (session.ignoreTimer) clearTimeout(session.ignoreTimer)
    session.overflowTimer = session.ignoreTimer = null
  }

  private scheduleOverflow(session: WatchSession): void {
    if (!session.overflowPending) {
      session.dam.destroy()
      session.emitter.clear()
    }
    session.overflowPending = true
    if (session.overflowTimer) clearTimeout(session.overflowTimer)
    session.overflowTimer = setTimeout(() => {
      session.overflowTimer = null
      if (this.sessions.get(session.windowId) !== session || session.rootMissing) return
      session.overflowPending = false
      session.callbacks.onStatus?.('resync')
      session.emitter.resume()
    }, 1000)
    session.overflowTimer.unref?.()
  }

  private scheduleIgnoreRefresh(session: WatchSession): void {
    if (!readExplorerSettings(session.rootPath).respectGitignore) return
    if (session.ignoreTimer) clearTimeout(session.ignoreTimer)
    session.ignoreTimer = setTimeout(() => {
      session.ignoreTimer = null
      if (this.sessions.get(session.windowId) !== session || session.rootMissing) return
      this.applyExplorerSettings(session.rootPath)
      session.callbacks.onStatus?.('resync')
    }, 500)
  }

  private trackReady(session: WatchSession): void {
    for (const [path, timer] of session.readyTimers) {
      if (!session.appliedRoots.some((root) => root.path === path)) {
        clearTimeout(timer)
        session.readyTimers.delete(path)
      }
    }
    for (const path of session.readyRoots) {
      if (!session.appliedRoots.some((root) => root.path === path)) session.readyRoots.delete(path)
    }
    for (const root of session.appliedRoots) {
      if (session.readyTimers.has(root.path) || session.readyRoots.has(root.path)) continue
      const timer = setTimeout(() => {
        session.readyTimers.delete(root.path)
        if (this.sessions.get(session.windowId) === session && !session.rootMissing)
          this.markDegradedRoot(session, root.path)
      }, this.readyTimeoutMs)
      timer.unref?.()
      session.readyTimers.set(root.path, timer)
    }
  }

  private markDegradedRoot(session: WatchSession, path: string): void {
    if (session.degradedRoots.has(path)) return
    session.degradedRoots.add(path)
    session.callbacks.onStatus?.('degraded', [...session.degradedRoots])
  }

  private getWorkerPath(): string {
    return join(__dirname, 'workers/fileWatcherWorker.js')
  }
}

export function classifyWatcherError(message: string): 'exhausted' | 'other' {
  return /EMFILE|ENFILE|ENOSPC|too many open files|no space left on device/i.test(message)
    ? 'exhausted'
    : 'other'
}
