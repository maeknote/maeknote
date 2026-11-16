import { lstatSync } from 'fs'
import type { ExplorerSettings } from '../../shared/types'
import { resolve, sep } from 'path'
import type { WatchScope } from '../../shared/types'

export type WatchMode = 'full' | 'reduced'
export type WatchRootKind = 'workspace-root' | 'open-file' | 'database-folder' | 'expanded-folder'

export interface WatchWorkspaceMetrics {
  fileCount: number
  directoryCount: number
  watchedEntries?: number
}

export interface WatchRoot {
  path: string
  kind: WatchRootKind
  maxDepth?: number
}

export interface WatchPolicy {
  watchMode?: 'native' | 'polling'
  mode: WatchMode
  rootPath: string
  maxDepth?: number
  roots: WatchRoot[]
  metrics: WatchWorkspaceMetrics
  scope: WatchScope
  /**
   * When false, the worker ignores dot-prefixed paths below the root,
   * settings folders included. Undefined means true (watch dotfiles).
   */
  showHiddenFiles?: boolean
  /** Workspace-relative hidden paths still watched while `showHiddenFiles` is false. */
  shownHiddenPaths?: string[]
  /**
   * Workspace-relative folders read only when opened. Their contents are not
   * watched, except by watchers rooted inside them (an open file or an
   * expanded folder there).
   */
  deferredFolders?: string[]
}

export const DEFAULT_WATCH_SCOPE: WatchScope = {
  openFilePaths: [],
  databaseFolderPaths: [],
  expandedFolderPaths: []
}

const LARGE_WORKSPACE_FILE_THRESHOLD = 5000
const LARGE_WORKSPACE_DIRECTORY_THRESHOLD = 500
const LARGE_WORKSPACE_WATCHED_ENTRY_THRESHOLD = 5000

function isInside(rootPath: string, candidate: string): boolean {
  const root = resolve(rootPath)
  const target = resolve(candidate)
  return target === root || target.startsWith(root + sep)
}

function uniqueInside(rootPath: string, paths: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const rawPath of paths) {
    if (!rawPath || !isInside(rootPath, rawPath)) continue
    const normalized = resolve(rawPath)
    if (seen.has(normalized)) continue
    seen.add(normalized)
    result.push(normalized)
  }
  return result
}

function shouldUseReducedMode(metrics: WatchWorkspaceMetrics): boolean {
  return (
    metrics.fileCount > LARGE_WORKSPACE_FILE_THRESHOLD ||
    metrics.directoryCount > LARGE_WORKSPACE_DIRECTORY_THRESHOLD ||
    (metrics.watchedEntries ?? 0) > LARGE_WORKSPACE_WATCHED_ENTRY_THRESHOLD
  )
}

export function buildWatchPolicy(
  rootPath: string,
  metrics: WatchWorkspaceMetrics,
  scope: WatchScope = DEFAULT_WATCH_SCOPE,
  options: Partial<ExplorerSettings> & { forceReduced?: boolean } = {}
): WatchPolicy {
  const showHiddenFiles = options.showHiddenFiles ?? true
  const shownHiddenPaths = options.shownHiddenPaths ?? []
  const deferredFolders = options.deferredFolders ?? []
  const normalizedRoot = resolve(rootPath)
  const normalizedScope: WatchScope = {
    openFilePaths: uniqueInside(normalizedRoot, scope.openFilePaths),
    databaseFolderPaths: uniqueInside(normalizedRoot, scope.databaseFolderPaths).filter(
      (path) => !hasSymlinkAncestor(normalizedRoot, path)
    ),
    expandedFolderPaths: uniqueInside(normalizedRoot, scope.expandedFolderPaths).filter(
      (path) => !hasSymlinkAncestor(normalizedRoot, path)
    )
  }

  const mode: WatchMode = options.forceReduced || shouldUseReducedMode(metrics) ? 'reduced' : 'full'
  if (mode === 'full') {
    return {
      watchMode: options.watchMode ?? 'native',
      mode,
      rootPath: normalizedRoot,
      roots: [{ path: normalizedRoot, kind: 'workspace-root' }],
      metrics,
      scope: normalizedScope,
      showHiddenFiles,
      shownHiddenPaths,
      deferredFolders
    }
  }

  const roots: WatchRoot[] = [
    { path: normalizedRoot, kind: 'workspace-root', maxDepth: 1 },
    ...normalizedScope.databaseFolderPaths.map(
      (path): WatchRoot => ({
        path,
        kind: 'database-folder',
        maxDepth: 1
      })
    ),
    ...normalizedScope.expandedFolderPaths.map(
      (path): WatchRoot => ({
        path,
        kind: 'expanded-folder',
        maxDepth: 1
      })
    ),
    ...normalizedScope.openFilePaths.map(
      (path): WatchRoot => ({
        path,
        kind: 'open-file',
        maxDepth: 0
      })
    )
  ]

  const deduped = new Map<string, WatchRoot>()
  for (const root of roots) {
    const existing = deduped.get(root.path)
    if (!existing || (root.maxDepth ?? Infinity) > (existing.maxDepth ?? Infinity)) {
      deduped.set(root.path, root)
    }
  }

  return {
    watchMode: options.watchMode ?? 'native',
    mode,
    rootPath: normalizedRoot,
    maxDepth: 1,
    roots: Array.from(deduped.values()),
    metrics,
    scope: normalizedScope,
    showHiddenFiles,
    shownHiddenPaths,
    deferredFolders
  }
}

function hasSymlinkAncestor(root: string, path: string): boolean {
  let current = root
  for (const part of path.slice(root.length).split(sep).filter(Boolean)) {
    current += sep + part
    try {
      if (lstatSync(current).isSymbolicLink()) return true
    } catch {
      /* Watch nonexistent paths on creation. */
    }
  }
  return false
}
