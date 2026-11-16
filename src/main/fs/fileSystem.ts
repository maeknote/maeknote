import { createDirectoryGuard, resolveDirentKind, resolveDirentKinds } from './direntKind'
import { getExcludeMatcher } from './excludeMatcher'
import { readDirectoryIndexed } from './directoryIndex'
import { SCAN_CONCURRENCY, mapLimit } from './parallelWalk'
// File System Scanner Module
// Handles recursive directory scanning with filtering

import { readdirSync, statSync, realpathSync, lstatSync, type Dirent } from 'fs'
import { join, basename, isAbsolute, relative, sep } from 'path'
import type { FileChange, FileChangeList, FileNode, HiddenEntry } from '../../shared/types'
import { HEAVY_DIRECTORY_NAMES, isAtomicTempName } from './ignorePatterns'
import { isHiddenEntryName, readExplorerSettings, toWorkspaceRelative } from './explorerSettings'

/**
 * Names to ignore during scanning.
 *
 * Heavy dependency/build/cache directories come from the shared list so the
 * scanner, the watcher worker, and the database manifest scan stay in sync.
 * The marker file below is managed metadata, not user content, and must never
 * surface as a tree node.
 */
const IGNORED_PATTERNS = new Set<string>([
  ...HEAVY_DIRECTORY_NAMES,
  '.DS_Store',
  '.maek-database.json'
])

/**
 * Check if a file/folder name should be ignored
 */
function shouldIgnore(name: string): boolean {
  return isAtomicTempName(name) || IGNORED_PATTERNS.has(name)
}

interface HiddenRule {
  rootPath: string
  showHiddenFiles: boolean
  shown: ReadonlySet<string>
}

/**
 * Whether a dot entry is hidden. Its parent was already let through, so only
 * the entry's own segment needs checking.
 */
function hidesEntry(rule: HiddenRule, fullPath: string, name: string): boolean {
  if (rule.showHiddenFiles || !isHiddenEntryName(name)) return false
  return !rule.shown.has(toWorkspaceRelative(rule.rootPath, fullPath))
}

export interface ScanOptions {
  /** When false, dot-prefixed entries are skipped unless listed in `shownHiddenPaths`. */
  showHiddenFiles?: boolean
  /** Workspace-relative hidden paths that stay visible while hidden files are off. */
  shownHiddenPaths?: readonly string[]
  /** Aborts the scan; the promise rejects with an `AbortError`. */
  signal?: AbortSignal
  /**
   * Folder inside `rootPath` to scan instead of the whole workspace. Its
   * descendants keep workspace-correct `parent` ids; the folder itself is not
   * included.
   */
  startPath?: string
  /**
   * Called with the number of entries found so far, at most every
   * `SCAN_PROGRESS_INTERVAL_MS` and once more at the end.
   */
  onProgress?: (entries: number) => void
  /**
   * Workspace-relative folders listed but not read (`deferredFolders`): they
   * come back as `deferred` nodes without children. `startPath` itself is
   * always read, which is how the tree loads one of them.
   */
  deferredPaths?: readonly string[]
}

/** Absolute paths of deferred folders, for a quick membership test. */
function deferredSet(rootPath: string, paths: readonly string[] | undefined): Set<string> {
  return new Set((paths ?? []).map((path) => join(rootPath, ...path.split('/'))))
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    const error = new Error('Scan cancelled')
    error.name = 'AbortError'
    throw error
  }
}

/**
 * Recursively scan a directory and return a flat array of FileNode objects.
 *
 * @param rootPath - The root directory path to scan
 * @returns Flat array of FileNode objects compatible with react-arborist
 */
export function scanDirectory(rootPath: string): FileNode[] {
  const results: FileNode[] = []
  const visited = new Set<string>()

  /**
   * Internal recursive function to traverse directory tree
   * @param currentPath - Current directory being scanned
   * @param parentId - Parent node's ID (absolute path), null for root-level items
   */
  function traverse(currentPath: string, parentId: string | null): void {
    const real = realpathSync(currentPath)
    if (visited.has(real)) return
    visited.add(real)
    let entries: string[]

    try {
      entries = readdirSync(currentPath)
    } catch (error) {
      // Skip directories we can't read (e.g., permission denied)
      // EACCES, EPERM, etc. - don't crash the entire scan
      console.warn(`[FileSystem] Cannot read directory: ${currentPath}`, error)
      return
    }

    for (const entry of entries) {
      // Skip ignored patterns
      if (shouldIgnore(entry)) {
        continue
      }

      const fullPath = join(currentPath, entry)
      let isDirectory: boolean

      try {
        const stat = statSync(fullPath)
        // Skip special files (pipes, sockets, device files, etc.)
        if (!stat.isFile() && !stat.isDirectory()) {
          continue
        }
        isDirectory = stat.isDirectory()
      } catch (error) {
        // Skip files we can't stat (broken symlinks, permission issues, etc.)
        console.warn(`[FileSystem] Cannot stat: ${fullPath}`, error)
        continue
      }

      // Add current node to results
      const node: FileNode = {
        id: fullPath,
        name: entry,
        parent: parentId,
        isDir: isDirectory
      }
      results.push(node)

      if (isDirectory) {
        traverse(fullPath, fullPath)
      }
    }
  }

  // Start traversal from root
  // Root-level items have parent: null
  traverse(rootPath, null)

  // Sort results: directories first, then alphabetically by name
  results.sort((a, b) => {
    // Directories come before files
    if (a.isDir !== b.isDir) {
      return a.isDir ? -1 : 1
    }
    // Alphabetical sort (case-insensitive)
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase())
  })

  return results
}

/** Minimum time between two `onProgress` calls of one scan. */
export const SCAN_PROGRESS_INTERVAL_MS = 250

/**
 * Async recursive scan used by workspace open/rescan IPC paths.
 *
 * The synchronous scanner above is simple but can block Electron's main process
 * long enough for macOS to show a beachball on large workspaces. This version
 * yields between batches so window input, protocol handling, and IPC can keep
 * moving while the scan is in progress.
 */
export async function scanDirectoryAsync(
  rootPath: string,
  options: ScanOptions = {}
): Promise<FileNode[]> {
  const {
    showHiddenFiles = true,
    shownHiddenPaths = [],
    signal,
    startPath,
    onProgress,
    deferredPaths
  } = options
  const deferred = deferredSet(rootPath, deferredPaths)
  const rule: HiddenRule = { rootPath, showHiddenFiles, shown: new Set(shownHiddenPaths) }
  const results: FileNode[] = []
  let lastProgressAt = Date.now()
  const reportProgress = (force: boolean): void => {
    if (!onProgress) return
    const now = Date.now()
    if (!force && now - lastProgressAt < SCAN_PROGRESS_INTERVAL_MS) return
    lastProgressAt = now
    onProgress(results.length)
  }
  const guard = await createDirectoryGuard(rootPath)
  const excluded = getExcludeMatcher(rootPath)
  const start = startPath ?? rootPath
  if (startPath && ancestorFolderChanges(startPath, rootPath, rule) === null) return []
  // The walk goes one level at a time. Within a level, folders are resolved and
  // listed in parallel, but claimed and processed in order, so which alias of a
  // folder wins and the order of `results` never depend on timing.
  let level: Array<{ currentPath: string; parentId: string | null }> = [
    { currentPath: start, parentId: start === rootPath ? null : start }
  ]
  let processed = 0

  while (level.length > 0) {
    throwIfAborted(signal)
    const resolved = await mapLimit(level, SCAN_CONCURRENCY, (dir) =>
      guard.resolve(dir.currentPath)
    )
    const entering: Array<{ currentPath: string; parentId: string | null; canonical: string }> = []
    level.forEach((dir, index) => {
      const canonical = resolved[index]
      if (canonical !== null && guard.claim(canonical)) entering.push({ ...dir, canonical })
    })
    throwIfAborted(signal)
    const listings = await mapLimit(entering, SCAN_CONCURRENCY, async (dir) => {
      try {
        return await readDirectoryIndexed(dir.currentPath)
      } catch (error) {
        console.warn(`[FileSystem] Cannot read directory: ${dir.currentPath}`, error)
        return null
      }
    })
    const next: typeof level = []
    // Ignored and hidden entries are dropped by name first, so their links are never followed.
    const visible = entering.map(({ currentPath }, index) => ({
      parent: currentPath,
      entries:
        listings[index]?.filter(
          (entry) =>
            !shouldIgnore(entry.name) &&
            !hidesEntry(rule, join(currentPath, entry.name), entry.name)
        ) ?? null
    }))
    const kinds = await resolveDirentKinds(visible, SCAN_CONCURRENCY)
    throwIfAborted(signal)

    for (const [index, { currentPath, parentId, canonical }] of entering.entries()) {
      const entries: Dirent[] | null = visible[index].entries
      if (!entries) continue
      for (const [entryIndex, entry] of entries.entries()) {
        const resolvedKind = kinds[index][entryIndex]
        if (!resolvedKind) continue

        const fullPath = join(currentPath, entry.name)
        const isDirectory = resolvedKind.kind === 'dir'
        if (
          excluded(fullPath, isDirectory, {
            canonicalDir: canonical,
            isSymlink: resolvedKind.isSymlink
          })
        )
          continue
        const isDeferred = isDirectory && deferred.has(fullPath)
        results.push({
          id: fullPath,
          name: entry.name,
          parent: parentId,
          isDir: isDirectory,
          ...(resolvedKind.isSymlink ? { isSymlink: true } : {}),
          ...(isDeferred ? { deferred: true } : {})
        })

        if (isDirectory && !isDeferred) {
          next.push({ currentPath: fullPath, parentId: fullPath })
        }

        processed += 1
        if (processed % 500 === 0) {
          await new Promise<void>((resolve) => setImmediate(resolve))
          throwIfAborted(signal)
          reportProgress(false)
        }
      }
    }
    level = next
  }

  reportProgress(true)
  return sortNodes(results)
}

/** Folders first, then names without regard to case. Ties keep a stable, timing-free order. */
function sortNodes(nodes: FileNode[]): FileNode[] {
  const keys = new Map<FileNode, string>()
  for (const node of nodes) keys.set(node, node.name.toLowerCase())
  return nodes.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
    const byName = keys.get(a)!.localeCompare(keys.get(b)!)
    if (byName !== 0 || a.parent === b.parent) return byName
    return (a.parent ?? '') < (b.parent ?? '') ? -1 : 1
  })
}

const HIDDEN_LIST_MAX_ENTRIES = 500
const HIDDEN_LIST_MAX_DIRECTORIES = 20_000

/**
 * Lists dot-prefixed entries in the workspace for the settings page.
 *
 * Walks visible folders, plus hidden folders the user already shows (so their
 * own dot entries can be listed too). Fixed exclusions (`.git`, ...) are never
 * listed. Stops early on very large workspaces and reports `truncated`.
 */
export async function listHiddenEntries(
  rootPath: string,
  shownHiddenPaths: readonly string[] = []
): Promise<{ entries: HiddenEntry[]; truncated: boolean }> {
  const shown = new Set(shownHiddenPaths)
  const entries: HiddenEntry[] = []
  const pending: string[] = [rootPath]
  let visited = 0
  let truncated = false

  while (pending.length > 0) {
    if (entries.length >= HIDDEN_LIST_MAX_ENTRIES || visited >= HIDDEN_LIST_MAX_DIRECTORIES) {
      truncated = true
      break
    }
    const currentPath = pending.pop()!
    visited += 1
    let dirents: Dirent[]
    try {
      dirents = await readDirectoryIndexed(currentPath)
    } catch {
      continue
    }
    for (const entry of dirents) {
      if (shouldIgnore(entry.name)) continue
      if (!entry.isFile() && !entry.isDirectory()) continue
      const fullPath = join(currentPath, entry.name)
      const relativePath = toWorkspaceRelative(rootPath, fullPath)
      const isDir = entry.isDirectory()
      if (isHiddenEntryName(entry.name)) {
        entries.push({ path: relativePath, isDir })
        if (isDir && shown.has(relativePath)) pending.push(fullPath)
      } else if (isDir) {
        pending.push(fullPath)
      }
    }
    if (visited % 200 === 0) await new Promise<void>((resolve) => setImmediate(resolve))
  }

  entries.sort((a, b) => a.path.toLowerCase().localeCompare(b.path.toLowerCase()))
  return { entries, truncated }
}

/**
 * Get the display name from a path
 */
export function getDirectoryName(dirPath: string): string {
  return basename(dirPath)
}

let rescanSeqCounter = 1_000_000

function nextRescanSeq(): number {
  rescanSeqCounter += 1
  return rescanSeqCounter
}

/**
 * Read one directory non-recursively and produce an `add` `FileChangeList`
 * for every entry currently present on disk.
 *
 * Used to recover from chokidar dropping `addDir` events: when the renderer
 * detects a node whose parent is missing from the tree, it asks main to
 * rescan that parent. The parent itself is the node that went missing, so
 * the batch also re-adds every folder between `rootPath` and `absPath`
 * (shallowest first). Idempotent — entries already in the tree are skipped
 * by `applyChanges` via the indexById check.
 *
 * Async (uses `fs.promises.readdir` with dirents) so it does not block the
 * main process event loop. Does NOT emit deletions — chokidar owns that.
 */
export async function rescanDirectoryShallow(
  absPath: string,
  rootPath = absPath
): Promise<FileChangeList> {
  let entries: Dirent[]
  try {
    entries = await readDirectoryIndexed(absPath)
  } catch (error) {
    console.warn(`[FileSystem] rescanDirectoryShallow failed: ${absPath}`, error)
    return { rootPath: absPath, seq: nextRescanSeq(), changes: [], origin: 'rescan' }
  }

  const { showHiddenFiles, shownHiddenPaths, deferredFolders } = readExplorerSettings(rootPath)
  const rule: HiddenRule = { rootPath, showHiddenFiles, shown: new Set(shownHiddenPaths) }
  const deferred = deferredSet(rootPath, deferredFolders)

  const ancestors = ancestorFolderChanges(absPath, rootPath, rule)
  if (ancestors === null)
    return { rootPath: absPath, seq: nextRescanSeq(), changes: [], origin: 'rescan' }

  const changes: FileChange[] = []
  const excluded = getExcludeMatcher(rootPath)
  for (const entry of entries) {
    if (shouldIgnore(entry.name)) continue
    const resolved = await resolveDirentKind(absPath, entry)
    if (!resolved) continue

    const fullPath = join(absPath, entry.name)
    if (hidesEntry(rule, fullPath, entry.name)) continue
    const isDir = resolved.kind === 'dir'
    if (excluded(fullPath, isDir)) continue
    const node: FileNode = {
      id: fullPath,
      name: entry.name,
      parent: absPath === rootPath ? null : absPath,
      isDir,
      ...(resolved.isSymlink ? { isSymlink: true } : {}),
      ...(isDir && deferred.has(fullPath) ? { deferred: true } : {})
    }
    changes.push({ op: 'add', node, isDir })
  }

  // Shallowest-first within this batch is trivially satisfied (single level),
  // but keep the order stable: directories before files.
  changes.sort((a, b) => {
    const aDir = a.node?.isDir ? 0 : 1
    const bDir = b.node?.isDir ? 0 : 1
    return aDir - bDir
  })

  return {
    rootPath: absPath,
    seq: nextRescanSeq(),
    changes: [...ancestors, ...changes],
    origin: 'rescan'
  }
}

const RECONCILE_MAX_DIRECTORIES = 200

/**
 * Compare folders the tree shows against disk, one level deep.
 *
 * Children the tree has but disk lacks become deletes; children on disk the
 * tree lacks become adds, with a new folder's whole subtree included. A folder
 * that cannot be read is skipped rather than emptied: its own removal is
 * reported by its parent's comparison.
 */
export async function reconcileDirectories(
  rootPath: string,
  directories: ReadonlyArray<{ path: string; knownChildren: readonly string[] }>
): Promise<FileChangeList> {
  const { showHiddenFiles, shownHiddenPaths, deferredFolders } = readExplorerSettings(rootPath)
  const rule: HiddenRule = { rootPath, showHiddenFiles, shown: new Set(shownHiddenPaths) }
  const excluded = getExcludeMatcher(rootPath)
  const deferred = deferredSet(rootPath, deferredFolders)
  const deletes: FileChange[] = []
  const adds: FileNode[] = []

  for (const directory of directories.slice(0, RECONCILE_MAX_DIRECTORIES)) {
    const absPath = directory.path
    // Also rejects paths outside the workspace and ignored/hidden folders.
    if (ancestorFolderChanges(absPath, rootPath, rule) === null) continue

    let entries: Dirent[]
    try {
      entries = await readDirectoryIndexed(absPath)
    } catch {
      continue
    }

    const onDisk = new Map<string, { isDir: boolean; isSymlink: boolean }>()
    for (const entry of entries) {
      if (shouldIgnore(entry.name)) continue
      const resolved = await resolveDirentKind(absPath, entry)
      if (!resolved) continue
      const fullPath = join(absPath, entry.name)
      if (hidesEntry(rule, fullPath, entry.name)) continue
      const isDir = resolved.kind === 'dir'
      if (!excluded(fullPath, isDir)) onDisk.set(fullPath, { isDir, isSymlink: resolved.isSymlink })
    }

    const known = new Set(directory.knownChildren)
    for (const id of known) {
      if (!onDisk.has(id)) deletes.push({ op: 'delete', path: id, isDir: false })
    }

    const parent = absPath === rootPath ? null : absPath
    for (const [fullPath, { isDir, isSymlink }] of onDisk) {
      if (known.has(fullPath)) continue
      const isDeferred = isDir && deferred.has(fullPath)
      adds.push({
        id: fullPath,
        name: basename(fullPath),
        parent,
        isDir,
        ...(isSymlink ? { isSymlink: true } : {}),
        ...(isDeferred ? { deferred: true } : {})
      })
      if (!isDir || isDeferred) continue
      const subtree = await scanDirectoryAsync(rootPath, {
        showHiddenFiles,
        shownHiddenPaths,
        startPath: fullPath,
        deferredPaths: deferredFolders
      })
      adds.push(...subtree)
    }
  }

  // Parents before children, so the renderer never sees a false orphan.
  adds.sort((a, b) => a.id.split(sep).length - b.id.split(sep).length)
  const changes: FileChange[] = [
    ...deletes,
    ...adds.map((node): FileChange => ({ op: 'add', node, isDir: node.isDir }))
  ]
  return { rootPath, seq: nextRescanSeq(), changes, origin: 'rescan' }
}

/**
 * `add` changes for each folder from just below `rootPath` down to `absPath`,
 * shallowest first. Returns null when one of them is ignored or hidden, since
 * the tree must not show anything inside such a folder.
 */
function ancestorFolderChanges(
  absPath: string,
  rootPath: string,
  rule: HiddenRule
): FileChange[] | null {
  const rel = relative(rootPath, absPath)
  if (!rel) return []
  if (rel.startsWith('..') || isAbsolute(rel)) return null

  const changes: FileChange[] = []
  let current = rootPath
  const visited = new Set<string>()
  try {
    visited.add(realpathSync(rootPath))
  } catch {
    return null
  }
  for (const name of rel.split(sep)) {
    if (shouldIgnore(name)) return null
    const fullPath = join(current, name)
    if (hidesEntry(rule, fullPath, name) || getExcludeMatcher(rootPath)(fullPath, true)) return null
    try {
      const real = realpathSync(fullPath)
      if (visited.has(real)) return null
      visited.add(real)
      if (lstatSync(fullPath).isSymbolicLink()) {
        const relTarget = relative(realpathSync(rootPath), realpathSync(fullPath))
        if (!relTarget.startsWith(`..${sep}`) && relTarget !== '..' && !isAbsolute(relTarget))
          return null
      }
    } catch {
      return null
    }
    changes.push({
      op: 'add',
      node: { id: fullPath, name, parent: current === rootPath ? null : current, isDir: true },
      isDir: true
    })
    current = fullPath
  }
  return changes
}
