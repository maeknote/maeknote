// File System Scanner Module
// Handles recursive directory scanning with filtering

import { readdirSync, statSync, type Dirent } from 'fs'
import { readdir } from 'fs/promises'
import { join, basename } from 'path'
import type { FileChange, FileChangeList, FileNode } from '../../shared/types'

const WORKSPACE_SETTINGS_FOLDERS = new Set(['.maek', '.codex', '.claude'])

function getWorkspaceSettingsKind(
  name: string
): NonNullable<FileNode['workspaceSettingsKind']> | null {
  if (name === '.maek') return 'maek'
  if (name === '.codex') return 'codex'
  if (name === '.claude') return 'claude'
  return null
}

/**
 * Patterns to ignore during scanning
 * These folders/files are excluded to prevent noise and performance issues
 */
const IGNORED_PATTERNS = new Set([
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

/**
 * Check if a file/folder name should be ignored
 */
function isWorkspaceSettingsEntry(name: string, currentPath: string, rootPath: string): boolean {
  return WORKSPACE_SETTINGS_FOLDERS.has(name) && currentPath === rootPath
}

function shouldIgnore(name: string, currentPath: string, rootPath: string): boolean {
  if (isWorkspaceSettingsEntry(name, currentPath, rootPath)) return false
  return IGNORED_PATTERNS.has(name)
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
      if (shouldIgnore(entry, currentPath, rootPath)) {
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
      const isWorkspaceSettings = isWorkspaceSettingsEntry(entry, currentPath, rootPath)
      const workspaceSettingsKind = getWorkspaceSettingsKind(entry)
      const node: FileNode = {
        id: fullPath,
        name: entry,
        parent: parentId,
        isDir: isDirectory,
        ...(isWorkspaceSettings && workspaceSettingsKind
          ? { isWorkspaceSettings: true, workspaceSettingsKind }
          : {})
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
export async function scanDirectoryAsync(rootPath: string): Promise<FileNode[]> {
  const results: FileNode[] = []
  const pending: Array<{ currentPath: string; parentId: string | null }> = [
    { currentPath: rootPath, parentId: null }
  ]
  let processed = 0

  while (pending.length > 0) {
    const { currentPath, parentId } = pending.pop()!
    let entries: Dirent[]

    try {
      entries = await readdir(currentPath, { withFileTypes: true })
    } catch (error) {
      console.warn(`[FileSystem] Cannot read directory: ${currentPath}`, error)
      continue
    }

    for (const entry of entries) {
      if (shouldIgnore(entry.name, currentPath, rootPath)) continue
      if (!entry.isFile() && !entry.isDirectory()) continue

      const fullPath = join(currentPath, entry.name)
      const isDirectory = entry.isDirectory()
      const isWorkspaceSettings = isWorkspaceSettingsEntry(entry.name, currentPath, rootPath)
      const workspaceSettingsKind = getWorkspaceSettingsKind(entry.name)
      results.push({
        id: fullPath,
        name: entry.name,
        parent: parentId,
        isDir: isDirectory,
        ...(isWorkspaceSettings && workspaceSettingsKind
          ? { isWorkspaceSettings: true, workspaceSettingsKind }
          : {})
      })

      if (isDirectory) {
        pending.push({ currentPath: fullPath, parentId: fullPath })
      }

      processed += 1
      if (processed % 500 === 0) {
        await new Promise<void>((resolve) => setImmediate(resolve))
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
    entries = await readdir(absPath, { withFileTypes: true })
  } catch (error) {
    console.warn(`[FileSystem] rescanDirectoryShallow failed: ${absPath}`, error)
    return { rootPath: absPath, seq: nextRescanSeq(), changes: [] }
  }

  const changes: FileChange[] = []
  for (const entry of entries) {
    if (shouldIgnore(entry.name, absPath, rootPath)) continue
    if (!entry.isFile() && !entry.isDirectory()) continue

    const fullPath = join(absPath, entry.name)
    const isDir = entry.isDirectory()
    const isWorkspaceSettings = isWorkspaceSettingsEntry(entry.name, absPath, rootPath)
    const workspaceSettingsKind = getWorkspaceSettingsKind(entry.name)
    const node: FileNode = {
      id: fullPath,
      name: entry.name,
      parent: absPath === rootPath ? null : absPath,
      isDir,
      ...(isWorkspaceSettings && workspaceSettingsKind
        ? { isWorkspaceSettings: true, workspaceSettingsKind }
        : {})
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
