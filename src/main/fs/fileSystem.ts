import { createDirectoryGuard, resolveDirentKind } from './direntKind'
import { getExcludeMatcher } from './excludeMatcher'
import { readDirectoryIndexed } from './directoryIndex'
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
  const { showHiddenFiles = true, shownHiddenPaths = [], signal, startPath } = options
  const rule: HiddenRule = { rootPath, showHiddenFiles, shown: new Set(shownHiddenPaths) }
  const results: FileNode[] = []
  const mayEnter = await createDirectoryGuard(rootPath)
  const excluded = getExcludeMatcher(rootPath)
  const start = startPath ?? rootPath
  if (startPath && ancestorFolderChanges(startPath, rootPath, rule) === null) return []
  const pending: Array<{ currentPath: string; parentId: string | null }> = [
    { currentPath: start, parentId: start === rootPath ? null : start }
  ]
  let processed = 0

  while (pending.length > 0) {
    throwIfAborted(signal)
    const { currentPath, parentId } = pending.pop()!
    if (!(await mayEnter(currentPath))) continue
    let entries: Dirent[]

    try {
      entries = await readDirectoryIndexed(currentPath)
    } catch (error) {
      console.warn(`[FileSystem] Cannot read directory: ${currentPath}`, error)
      continue
    }

    for (const entry of entries) {
      if (shouldIgnore(entry.name)) continue
      const resolved = await resolveDirentKind(currentPath, entry)
      if (!resolved) continue

      const fullPath = join(currentPath, entry.name)
      if (hidesEntry(rule, fullPath, entry.name)) continue
      const isDirectory = resolved.kind === 'dir'
      if (excluded(fullPath, isDirectory)) continue
      results.push({
        id: fullPath,
        name: entry.name,
        parent: parentId,
        isDir: isDirectory,
        ...(resolved.isSymlink ? { isSymlink: true } : {})
      })

      if (isDirectory) {
        pending.push({ currentPath: fullPath, parentId: fullPath })
      }

      processed += 1
      if (processed % 500 === 0) {
        await new Promise<void>((resolve) => setImmediate(resolve))
        throwIfAborted(signal)
      }
    }
  }

  results.sort((a, b) => {
    if (a.isDir !== b.isDir) {
      return a.isDir ? -1 : 1
    }
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase())
  })

  return results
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

  const { showHiddenFiles, shownHiddenPaths } = readExplorerSettings(rootPath)
  const rule: HiddenRule = { rootPath, showHiddenFiles, shown: new Set(shownHiddenPaths) }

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
      ...(resolved.isSymlink ? { isSymlink: true } : {})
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
  const { showHiddenFiles, shownHiddenPaths } = readExplorerSettings(rootPath)
  const rule: HiddenRule = { rootPath, showHiddenFiles, shown: new Set(shownHiddenPaths) }
  const excluded = getExcludeMatcher(rootPath)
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
      adds.push({
        id: fullPath,
        name: basename(fullPath),
        parent,
        isDir,
        ...(isSymlink ? { isSymlink: true } : {})
      })
      if (!isDir) continue
      const subtree = await scanDirectoryAsync(rootPath, {
        showHiddenFiles,
        shownHiddenPaths,
        startPath: fullPath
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
