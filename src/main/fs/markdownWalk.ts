// Recursive Markdown listing shared by the workspace database ("All notes")
// and the HTML page note query. Skips hidden folders, app folders, heavy
// folders (node_modules and the like), folders excluded in explorer settings,
// and symlinks, so a scan never leaves the workspace.

import { lstat, readdir } from 'fs/promises'
import { join, sep } from 'path'
import { assertWorkspacePath } from './workspacePath'
import { getExcludeMatcher } from './excludeMatcher'
import { HEAVY_DIRECTORY_NAMES } from './ignorePatterns'

export interface MarkdownScanLimits {
  /** Markdown files one scan may return. */
  maxNotes: number
  /** Directory entries one scan may visit. */
  maxEntries: number
}

/** page.query(): no index, every matching note is returned per call. */
export const QUERY_SCAN_LIMITS: MarkdownScanLimits = { maxNotes: 20_000, maxEntries: 300_000 }
/** Indexed features (backlinks, All notes): no cap; symlinks are skipped, so the walk ends. */
export const UNLIMITED_SCAN: MarkdownScanLimits = { maxNotes: Infinity, maxEntries: Infinity }

export const SKIPPED_NOTE_DIRECTORIES = new Set<string>([
  ...HEAVY_DIRECTORY_NAMES,
  '.maek',
  '.maek-data'
])

export class MarkdownScanLimitError extends Error {
  constructor(
    readonly kind: 'notes' | 'entries',
    readonly limit: number
  ) {
    super(
      kind === 'notes'
        ? `More than ${limit} notes to scan`
        : 'The workspace is too large to scan at once'
    )
    this.name = 'MarkdownScanLimitError'
  }
}

export class MarkdownScanForbiddenError extends Error {
  constructor() {
    super('Folder cannot be scanned')
  }
}

export class MarkdownScanMissingError extends Error {
  constructor(readonly folder: string) {
    super(`Folder not found: ${folder}`)
    this.name = 'MarkdownScanMissingError'
  }
}

/** Whether a workspace-relative path (forward slashes) sits in a folder scans skip. */
export function isSkippedNotePath(relativePath: string): boolean {
  const segments = relativePath.split('/')
  segments.pop()
  return segments.some(
    (segment) => segment.startsWith('.') || SKIPPED_NOTE_DIRECTORIES.has(segment)
  )
}

/**
 * Lists `.md` files under `from` ('' = the whole workspace) as workspace-relative
 * paths with forward slashes. Throws MarkdownScanLimitError past `limits`.
 * `onFound` gets the running note count (throttled by the caller).
 */
export async function listWorkspaceMarkdown(
  root: string,
  from: string,
  limits: MarkdownScanLimits,
  onFound?: (count: number) => void
): Promise<string[]> {
  const isExcluded = getExcludeMatcher(root)
  if (
    from &&
    (from.split('/').some((part) => part.startsWith('.') || SKIPPED_NOTE_DIRECTORIES.has(part)) ||
      isExcluded(join(root, from), true))
  )
    throw new MarkdownScanForbiddenError()
  const files: string[] = []
  let visited = 0
  // `knownCanonical` is set for subfolders: the walk reached them through plain
  // (non-link) folders only, so their canonical path is the parent's plus their
  // name and their chain needs no re-check. Only the start folder is fully
  // validated (an lstat per ancestor plus two realpaths was most of the walk).
  const walk = async (relativeDir: string, knownCanonical?: string): Promise<void> => {
    const absoluteDir = relativeDir ? join(root, ...relativeDir.split('/')) : root
    let canonicalDir: string
    if (knownCanonical === undefined) {
      try {
        canonicalDir = await assertWorkspacePath(root, absoluteDir)
      } catch (error) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')
          throw new MarkdownScanMissingError(from)
        throw new MarkdownScanForbiddenError()
      }
    } else {
      // Swapped for a link since its parent was read: do not follow it.
      try {
        if ((await lstat(absoluteDir)).isSymbolicLink()) return
      } catch {
        return
      }
      canonicalDir = knownCanonical
    }
    let entries
    try {
      entries = await readdir(absoluteDir, { withFileTypes: true })
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
        if (relativeDir === from) throw new MarkdownScanMissingError(from)
        return
      }
      throw error
    }
    const subdirectories: string[] = []
    const childCanonical = (name: string): string =>
      canonicalDir.endsWith(sep) ? canonicalDir + name : canonicalDir + sep + name
    // Symlinks are skipped below, so every entry checked here is a plain one.
    const plainEntry = { canonicalDir, isSymlink: false }
    for (const entry of entries) {
      if (++visited > limits.maxEntries)
        throw new MarkdownScanLimitError('entries', limits.maxEntries)
      if (entry.isSymbolicLink()) continue
      const relativePath = relativeDir ? `${relativeDir}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || SKIPPED_NOTE_DIRECTORIES.has(entry.name)) continue
        if (isExcluded(join(root, ...relativePath.split('/')), true, plainEntry)) continue
        subdirectories.push(relativePath)
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
        if (isExcluded(join(root, ...relativePath.split('/')), false, plainEntry)) continue
        files.push(relativePath)
        if (files.length > limits.maxNotes)
          throw new MarkdownScanLimitError('notes', limits.maxNotes)
      }
    }
    onFound?.(files.length)
    for (const directory of subdirectories)
      await walk(directory, childCanonical(directory.slice(directory.lastIndexOf('/') + 1)))
  }
  await walk(from)
  return files
}
