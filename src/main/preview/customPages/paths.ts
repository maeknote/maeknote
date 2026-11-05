// Path rules for HTML pages. Pure helpers work on workspace-relative POSIX
// paths so they match the web version; the guards at the bottom touch disk.

import { lstat, realpath } from 'fs/promises'
import { posix, resolve, join, sep, dirname, basename } from 'path'
import { HEAVY_DIRECTORY_NAMES } from '../../fs/ignorePatterns'
import { assertWorkspacePath, WorkspacePathError } from '../../fs/workspacePath'
import { badRequest, fsError, isErrno, pageError } from './errors'
import { isProtectedPath } from '../../security/paths'

/** Formats a free page may read and write by path, keyed by extension. */
export const FREE_PAGE_FORMATS: Readonly<Record<string, 'json' | 'text'>> = {
  '.json': 'json',
  '.html': 'text',
  '.htm': 'text',
  '.csv': 'text',
  '.tsv': 'text',
  '.md': 'text',
  '.markdown': 'text',
  '.txt': 'text',
  '.yaml': 'text',
  '.yml': 'text'
}

export const FREE_PAGE_MAX_BYTES = 8 * 1024 * 1024

/** Rejects absolute paths, backslashes, NUL, parent traversal and app metadata. */
export function isSafeRelativePath(value: string): boolean {
  return (
    !value.includes('\0') &&
    !value.includes('\\') &&
    !value.startsWith('/') &&
    !value.split('/').some((segment) => segment === '..' || segment.toLowerCase() === '.maek')
  )
}

export function posixJoin(base: string, relative: string): string {
  return posix.normalize(posix.join(base, relative))
}

export function isInside(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(root + sep)
}

export function isHtmlPath(relativePath: string): boolean {
  const extension = posix.extname(relativePath).toLowerCase()
  return extension === '.html' || extension === '.htm'
}

/** The folder a free page may edit: the folder that holds the page. */
export function pageScope(page: string): string {
  const directory = posix.dirname(page)
  return directory === '.' ? '' : directory
}

export function isWithinScope(scope: string, target: string): boolean {
  return scope === '' || target.startsWith(scope + '/')
}

/**
 * Resolves a page-supplied path against the directory the request came from.
 * Returns null when the result leaves the workspace or is not a file path.
 */
export function resolvePagePath(directory: string, relative: string): string | null {
  if (!relative || relative.includes('\0') || relative.includes('\\') || relative.startsWith('/'))
    return null
  const target = posixJoin(directory, relative)
  if (target === '.' || target === '..' || target.startsWith('../')) return null
  return target
}

export function isManifestName(relativePath: string): boolean {
  const name = posix.basename(relativePath).toLowerCase()
  return name === 'maek.page.json' || name.endsWith('.maek.json')
}

/**
 * Files pages must never write: a written manifest would hand another page
 * write access without asking, and database manifests belong to Maek.
 */
export function isProtectedPageFile(relativePath: string): boolean {
  return (
    isManifestName(relativePath) ||
    posix.basename(relativePath).toLowerCase() === '.maek-database.json'
  )
}

export function freePageFormat(relativePath: string): 'json' | 'text' | null {
  return FREE_PAGE_FORMATS[posix.extname(relativePath).toLowerCase()] ?? null
}

export function encodePathSegments(relativePath: string): string {
  return relativePath.split('/').map(encodeURIComponent).join('/')
}

// The explorer hides these, so pages may not write into them either.
const IGNORED_NAMES = new Set<string>(
  [...HEAVY_DIRECTORY_NAMES, '.maek', '.maek-data', '.DS_Store'].map((name) => name.toLowerCase())
)

export function isIgnoredPath(relativePath: string): boolean {
  return relativePath
    .split('/')
    .some(
      (segment) =>
        IGNORED_NAMES.has(segment.toLowerCase()) || segment.toLowerCase().endsWith('.tmp')
    )
}

/** Workspace-relative, forward-slashed path for an absolute path inside root. */
export function toRelativePath(root: string, absolutePath: string): string {
  const relativePath = absolutePath === root ? '' : absolutePath.slice(root.length + 1)
  return relativePath.split(sep).join('/')
}

/**
 * realpath() that tolerates a missing leaf: resolves the deepest existing
 * ancestor and re-appends the missing segments.
 */
export async function realpathAllowingMissing(target: string): Promise<string> {
  let current = target
  const missing: string[] = []
  for (;;) {
    try {
      const real = await realpath(current)
      return missing.length ? join(real, ...missing.reverse()) : real
    } catch (error) {
      if (!isErrno(error, 'ENOENT')) throw error
      const parent = dirname(current)
      if (parent === current) throw error
      missing.push(basename(current))
      current = parent
    }
  }
}

/**
 * Resolves a workspace-relative path and proves it stays inside `root` (a
 * realpath), also through symlinks. Returns the lexical absolute path.
 */
export async function resolveInWorkspace(root: string, relativePath: string): Promise<string> {
  const candidate = resolve(root, relativePath)
  if (!isInside(root, candidate))
    throw pageError(403, 'forbidden', `Outside the workspace: ${relativePath}`)
  let real: string
  try {
    real = await realpathAllowingMissing(candidate)
  } catch {
    throw pageError(403, 'forbidden', `Cannot check the path: ${relativePath}`)
  }
  if (isProtectedPath(real)) throw pageError(403, 'forbidden', 'This path is managed by Maek Note')
  if (!isInside(root, real))
    throw pageError(403, 'forbidden', `Points outside the workspace: ${relativePath}`)
  return candidate
}

/** Like `resolveInWorkspace`, but rejects a symlink anywhere on the path. */
export async function workspaceTarget(root: string, relativePath: string): Promise<string> {
  const absolutePath = await resolveInWorkspace(root, relativePath)
  if (!isSafeRelativePath(relativePath) || isProtectedPageFile(relativePath))
    throw pageError(403, 'forbidden', 'This file is managed by Maek')
  const info = await lstat(absolutePath).catch((error) => {
    if (isErrno(error, 'ENOENT')) return null
    throw error
  })
  try {
    const actual = await assertWorkspacePath(root, info ? absolutePath : dirname(absolutePath))
    const actualTarget = info ? actual : join(actual, basename(absolutePath))
    const actualRelative = toRelativePath(await realpath(root), actualTarget)
    if (!isSafeRelativePath(actualRelative) || isProtectedPageFile(actualRelative))
      throw pageError(403, 'forbidden', 'This file is managed by Maek')
  } catch (error) {
    if (error instanceof WorkspacePathError && error.reason === 'symlink')
      throw badRequest('Symbolic links are not supported')
    if (isErrno(error, 'ENOENT')) throw fsError(error, relativePath)
    throw pageError(403, 'forbidden', 'Path cannot be accessed')
  }
  return absolutePath
}
