import { realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep, basename } from 'node:path'

/** Canonicalize existing ancestors without requiring a new leaf to exist. */
export function canonicalPath(value: string): string {
  if (typeof value !== 'string' || !isAbsolute(value) || value.includes('\0'))
    throw new Error('File access is not allowed')
  let current = resolve(value)
  const missing: string[] = []
  for (;;) {
    try {
      return join(realpathSync(current), ...missing.reverse())
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error
      const parent = dirname(current)
      if (parent === current) throw error
      missing.push(basename(current))
      current = parent
    }
  }
}

export function pathContains(root: string, target: string): boolean {
  const rel = relative(root, target)
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`)
}

let protectedPaths: string[] = []
try {
  const value: unknown = JSON.parse(process.env.MAEK_PROTECTED_PATHS ?? '[]')
  if (Array.isArray(value))
    protectedPaths = value
      .filter((path): path is string => typeof path === 'string')
      .map(canonicalPath)
} catch {
  // Main configures the list before it starts any file worker.
}

export function configureProtectedPaths(paths: string[]): void {
  protectedPaths = paths.map(canonicalPath)
  process.env.MAEK_PROTECTED_PATHS = JSON.stringify(protectedPaths)
}

export function isProtectedPath(path: string): boolean {
  const actual = canonicalPath(path)
  return protectedPaths.some((root) => pathContains(root, actual))
}

/**
 * Whether a plain (non-symlink) entry of an already canonical folder is protected.
 *
 * `readdir` returns on-disk names, so the canonical path of such an entry is
 * the folder's canonical path plus its name. Nothing touches the disk. Symlink
 * entries can lead elsewhere and still need `isProtectedPath`.
 */
export function isProtectedChild(canonicalDir: string, name: string): boolean {
  // Both sides are canonical absolute paths, so containment is a prefix test;
  // `path.relative` per root per entry was half the cost of a large scan.
  const actual = canonicalDir.endsWith(sep) ? canonicalDir + name : canonicalDir + sep + name
  return protectedPaths.some(
    (root) => actual === root || actual.startsWith(root.endsWith(sep) ? root : root + sep)
  )
}

export function assertPublicPath(path: string, metadata = false): string {
  const actual = canonicalPath(path)
  if (
    isProtectedPath(actual) ||
    (!metadata && actual.split(sep).some((part) => part.toLowerCase() === '.maek'))
  )
    throw new Error('This file is managed by Maek Note')
  return actual
}

/** Metadata is app-managed, but must still remain in its workspace. */
export function workspaceMetadataPath(root: string, leaf: string): string {
  const canonicalRoot = assertPublicPath(root)
  const target = join(root, '.maek', leaf)
  const actual = assertPublicPath(target, true)
  if (!pathContains(canonicalRoot, actual)) throw new Error('Workspace metadata leaves its folder')
  return target
}

export function workspaceDocumentPath(root: string, target: string): string {
  const canonicalRoot = assertPublicPath(root)
  const actual = assertPublicPath(target)
  if (!pathContains(canonicalRoot, actual)) throw new Error('File is outside the workspace')
  return target
}
