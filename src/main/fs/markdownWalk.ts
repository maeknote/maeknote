// Recursive Markdown listing shared by the workspace database ("All notes")
// and the HTML page note query. Skips hidden folders, app folders, heavy
// folders (node_modules and the like), folders excluded in explorer settings,
// and symlinks, so a scan never leaves the workspace.

import { readdir } from 'fs/promises'
import { join } from 'path'
import { assertWorkspacePath } from './workspacePath'
import { getExcludeMatcher } from './excludeMatcher'
import { HEAVY_DIRECTORY_NAMES } from './ignorePatterns'

/** Directory entries one scan may visit. */
export const MAX_VISITED_ENTRIES = 300_000
/** Markdown files one scan may return. */
export const MAX_NOTES = 20_000

export const SKIPPED_NOTE_DIRECTORIES = new Set<string>([
  ...HEAVY_DIRECTORY_NAMES,
  '.maek',
  '.maek-data'
])

export class MarkdownScanLimitError extends Error {
  constructor(message: string) {
    super(message)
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
 * paths with forward slashes. Throws MarkdownScanLimitError past the limits.
 */
export async function listWorkspaceMarkdown(root: string, from = ''): Promise<string[]> {
  const isExcluded = getExcludeMatcher(root)
  if (
    from &&
    (from.split('/').some((part) => part.startsWith('.') || SKIPPED_NOTE_DIRECTORIES.has(part)) ||
      isExcluded(join(root, from), true))
  )
    throw new MarkdownScanForbiddenError()
  const files: string[] = []
  let visited = 0
  const walk = async (relativeDir: string): Promise<void> => {
    const absoluteDir = relativeDir ? join(root, ...relativeDir.split('/')) : root
    try {
      await assertWorkspacePath(root, absoluteDir)
    } catch (error) {
      if (relativeDir === from) {
        if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')
          throw new MarkdownScanMissingError(from)
        throw new MarkdownScanForbiddenError()
      }
      return
    }
    let entries
    try {
      entries = await readdir(absoluteDir, { withFileTypes: true })
    } catch (error) {
      if (relativeDir === from && (error as NodeJS.ErrnoException).code === 'ENOENT')
        throw new MarkdownScanMissingError(from)
      return
    }
    const subdirectories: string[] = []
    for (const entry of entries) {
      if (++visited > MAX_VISITED_ENTRIES)
        throw new MarkdownScanLimitError('The workspace is too large to scan at once')
      if (entry.isSymbolicLink()) continue
      const relativePath = relativeDir ? `${relativeDir}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || SKIPPED_NOTE_DIRECTORIES.has(entry.name)) continue
        if (isExcluded(join(root, ...relativePath.split('/')), true)) continue
        subdirectories.push(relativePath)
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
        if (isExcluded(join(root, ...relativePath.split('/')), false)) continue
        files.push(relativePath)
        if (files.length > MAX_NOTES)
          throw new MarkdownScanLimitError(`More than ${MAX_NOTES} notes to scan`)
      }
    }
    for (const directory of subdirectories) await walk(directory)
  }
  await walk(from)
  return files
}
