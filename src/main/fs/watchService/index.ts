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

interface WatchSession {
  windowId: number
  sessionId: string
  rootPath: string
  child: UtilityProcess
  webContents: WebContents
  dam: EventDam
  callbacks: WatchCallbacks
  metrics: WatchWorkspaceMetrics
  scope: WatchScope
  /** Roots last handed to the worker, used to skip no-op scope updates. */
  appliedRoots: WatchRoot[]
  seq: number
  stopTimer: NodeJS.Timeout | null
}

const STOP_TIMEOUT_MS = 5000

export class UtilityProcessWatchService {
  private sessions = new Map<number, WatchSession>()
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
    const child = utilityProcess.fork(this.getWorkerPath(), [], {
      serviceName: 'Maek Note File Watcher',
      stdio: 'pipe'
    })

    const session: WatchSession = {
      windowId,
      sessionId,
      rootPath,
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
      seq: 0,
      stopTimer: null
    }

    child.on('message', (message) => this.handleWorkerMessage(windowId, message as WorkerMessage))
    child.on('exit', () => {
      const current = this.sessions.get(windowId)
      if (current?.sessionId === sessionId) {
        current.dam.destroy()
        this.sessions.delete(windowId)
      }
    })
    child.on('spawn', () => {
      child.postMessage({ type: 'start', sessionId, rootPath, policy })
    })
    child.stdout?.on('data', (chunk) => process.stdout.write(chunk))
    child.stderr?.on('data', (chunk) => process.stderr.write(chunk))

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
    session.child.postMessage({ type: 'updateScope', sessionId: session.sessionId, policy })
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
      session.child.postMessage({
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
    session.child.postMessage({
      type: 'stop',
      sessionId: session.sessionId,
      traceId: meta.traceId ?? null,
      reason: meta.reason ?? 'unknown'
    })
    if (meta.forceKill) {
      session.child.kill()
      return
    }
    session.stopTimer = setTimeout(() => {
      console.warn('[FileWatcher] close timeout, killing worker:', {
        traceId: meta.traceId ?? null,
        reason: meta.reason ?? 'unknown',
        windowId,
        rootPath: session.rootPath,
        sessionId: session.sessionId,
        closeTimeoutMs: STOP_TIMEOUT_MS
      })
      session.child.kill()
    }, STOP_TIMEOUT_MS)
    session.child.once('exit', () => {
      if (session.stopTimer) clearTimeout(session.stopTimer)
    })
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

  private handleWorkerMessage(windowId: number, message: WorkerMessage): void {
    const session = this.sessions.get(windowId)
    if (!session || message.sessionId !== session.sessionId) return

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
