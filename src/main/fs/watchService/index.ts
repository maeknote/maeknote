import { join } from 'path'
import { utilityProcess, type WebContents, type UtilityProcess } from 'electron'
import { statSync, existsSync } from 'fs'
import { basename, dirname } from 'path'
import { EventDam } from '../eventDam'
import type {
  FileChange,
  FileChangeList,
  FileNode,
  RawFileEvent,
  WatchScope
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
}

type WorkerMessage =
  | { type: 'raw-event'; sessionId: string; event: RawFileEvent }
  | { type: 'content-changed'; sessionId: string; path: string }
  | { type: 'ready'; sessionId: string; rootPath: string }
  | { type: 'stopped'; sessionId: string; closeMs: number }
  | { type: 'metrics'; sessionId: string; watchedDirectories: number; watchedEntries: number }
  | { type: 'error'; sessionId: string; error: string }

/**
 * One utility process per workspace root, shared by every window on that
 * root. Each window keeps its own session (and its own focused scope) inside
 * the worker; the process exits when its last session stops.
 */
interface WatchWorker {
  rootPath: string
  child: UtilityProcess
  spawned: boolean
  /** Messages posted before the process finished spawning. */
  queue: unknown[]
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
}

const STOP_TIMEOUT_MS = 5000

export class UtilityProcessWatchService {
  private sessions = new Map<number, WatchSession>()
  private workers = new Map<string, WatchWorker>()
  private sessionSeq = 0

  constructor(private readonly getMetrics: (rootPath: string) => WatchWorkspaceMetrics) {}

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
      dam: new EventDam(rootPath, (changes) => {
        const current = this.sessions.get(windowId)
        if (!current || current.sessionId !== sessionId) return
        callbacks.onTreeChanges({ ...changes, sessionId, seq: ++current.seq })
      }),
      callbacks,
      metrics,
      scope,
      appliedRoots: policy.roots,
      seq: 0
    }

    this.post(worker, { type: 'start', sessionId, rootPath, policy })

    this.sessions.set(windowId, session)

    return sessionId
  }

  updateScope(windowId: number, scope: WatchScope): boolean {
    const session = this.sessions.get(windowId)
    if (!session) return false
    session.scope = scope
    const policy = buildWatchPolicy(
      session.rootPath,
      session.metrics,
      scope,
      readExplorerSettings(session.rootPath)
    )
    // Restarting watchers drops every event in the gap, so only pay that cost
    // when the roots actually differ.
    if (sameRoots(session.appliedRoots, policy.roots)) return true
    session.appliedRoots = policy.roots
    this.post(session.worker, { type: 'updateScope', sessionId: session.sessionId, policy })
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
      if (session.rootPath !== rootPath) continue
      const policy = buildWatchPolicy(
        session.rootPath,
        session.metrics,
        session.scope,
        readExplorerSettings(session.rootPath)
      )
      session.appliedRoots = policy.roots
      this.post(session.worker, {
        type: 'start',
        sessionId: session.sessionId,
        rootPath: session.rootPath,
        policy
      })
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
      queue: [],
      sessionIds: new Set()
    }

    child.on('message', (message) => this.handleWorkerMessage(message as WorkerMessage))
    child.on('exit', () => {
      if (this.workers.get(rootPath) === worker) this.workers.delete(rootPath)
      for (const [windowId, session] of this.sessions) {
        if (session.worker !== worker) continue
        session.dam.destroy()
        this.sessions.delete(windowId)
      }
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
    if (worker.spawned) worker.child.postMessage(message)
    else worker.queue.push(message)
  }

  private releaseWorker(
    worker: WatchWorker,
    meta: { traceId?: string; reason?: string; forceKill?: boolean },
    windowId: number
  ): void {
    // A new window on this root forks a fresh worker instead of reusing one
    // that is shutting down.
    if (this.workers.get(worker.rootPath) === worker) this.workers.delete(worker.rootPath)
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
    for (const windowId of Array.from(this.sessions.keys())) {
      this.stop(windowId, meta)
    }
  }

  emitFileOperationChange(windowId: number, changes: FileChange[]): void {
    const session = this.sessions.get(windowId)
    if (!session || changes.length === 0 || session.webContents.isDestroyed()) return
    const payload: FileChangeList = {
      rootPath: session.rootPath,
      sessionId: session.sessionId,
      seq: ++session.seq,
      changes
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
      isDir: stat.isDirectory()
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

    switch (message.type) {
      case 'raw-event':
        session.dam.push(message.event)
        return
      case 'content-changed':
        session.callbacks.onContentChanged(message.path)
        return
      case 'ready':
        return
      case 'metrics':
        return
      case 'stopped':
        return
      case 'error':
        console.error('[FileWatcher] Error:', message.error)
        return
    }
  }

  private getWorkerPath(): string {
    return join(__dirname, 'workers/fileWatcherWorker.js')
  }
}
