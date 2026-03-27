// Path Utilities for Renderer
// Simple path operations that work in the browser environment
// (Node.js path module is not directly available in renderer)

/**
 * Join path segments together with forward slashes
 */
export function join(...parts: string[]): string {
  return parts.join('/').replace(/\/+/g, '/')
}

/**
 * Normalize a path by resolving "." and ".." segments.
 */
export function normalizePath(path: string): string {
  const isAbsolute = path.startsWith('/')
  const segments = path.split('/')
  const normalized: string[] = []

  for (const segment of segments) {
    if (!segment || segment === '.') continue
    if (segment === '..') {
      if (normalized.length > 0) normalized.pop()
      continue
    }
    normalized.push(segment)
  }

  if (isAbsolute) {
    return '/' + normalized.join('/')
  }

  return normalized.join('/') || '.'
}

/**
 * Get the directory name from a path
 */
export function dirname(path: string): string {
  const parts = path.split('/')
  parts.pop()
  return parts.join('/') || '/'
}

/**
 * Get the base name (last segment) from a path
 */
export function basename(path: string): string {
  const parts = path.split('/')
  return parts[parts.length - 1] || ''
}

/**
 * Resolve a target path relative to a base directory.
 */
export function resolvePath(baseDir: string, targetPath: string): string {
  if (targetPath.startsWith('/')) {
    return normalizePath(targetPath)
  }
  return normalizePath(join(baseDir, targetPath))
}

/**
 * Convert a local absolute file path to a file:// URL.
 */
export function toFileUrl(path: string): string {
  const normalizedPath = normalizePath(path)
  const encodedPath = normalizedPath
    .split('/')
    .map((segment, index) => {
      if (index === 0 && segment === '') return ''
      return encodeURIComponent(segment)
    })
    .join('/')

  return `file://${encodedPath}`
}
