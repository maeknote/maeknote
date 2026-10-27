import { readDirectoryIndexed } from './directoryIndex'
// File System Scanner Module
// Handles recursive directory scanning with filtering

import { readdirSync, statSync, type Dirent } from 'fs'
import { join, basename } from 'path'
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

  /**
   * Internal recursive function to traverse directory tree
   * @param currentPath - Current directory being scanned
   * @param parentId - Parent node's ID (absolute path), null for root-level items
   */
  function traverse(currentPath: string, parentId: string | null): void {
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
  const { showHiddenFiles = true, shownHiddenPaths = [], signal } = options
  const rule: HiddenRule = { rootPath, showHiddenFiles, shown: new Set(shownHiddenPaths) }
  const results: FileNode[] = []
  const pending: Array<{ currentPath: string; parentId: string | null }> = [
    { currentPath: rootPath, parentId: null }
  ]
  let processed = 0

  while (pending.length > 0) {
    throwIfAborted(signal)
    const { currentPath, parentId } = pending.pop()!
    let entries: Dirent[]

    try {
      entries = await readDirectoryIndexed(currentPath)
    } catch (error) {
      console.warn(`[FileSystem] Cannot read directory: ${currentPath}`, error)
      continue
    }

    for (const entry of entries) {
      if (shouldIgnore(entry.name)) continue
      if (!entry.isFile() && !entry.isDirectory()) continue

      const fullPath = join(currentPath, entry.name)
      if (hidesEntry(rule, fullPath, entry.name)) continue
      const isDirectory = entry.isDirectory()
      results.push({
        id: fullPath,
        name: entry.name,
        parent: parentId,
        isDir: isDirectory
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
 * rescan that parent. Idempotent — entries already in the tree are skipped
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
    return { rootPath: absPath, seq: nextRescanSeq(), changes: [] }
  }

  const changes: FileChange[] = []
  const { showHiddenFiles, shownHiddenPaths } = readExplorerSettings(rootPath)
  const rule: HiddenRule = { rootPath, showHiddenFiles, shown: new Set(shownHiddenPaths) }
  for (const entry of entries) {
    if (shouldIgnore(entry.name)) continue
    if (!entry.isFile() && !entry.isDirectory()) continue

    const fullPath = join(absPath, entry.name)
    if (hidesEntry(rule, fullPath, entry.name)) continue
    const isDir = entry.isDirectory()
    const node: FileNode = {
      id: fullPath,
      name: entry.name,
      parent: absPath === rootPath ? null : absPath,
      isDir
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

  return { rootPath: absPath, seq: nextRescanSeq(), changes }
}
