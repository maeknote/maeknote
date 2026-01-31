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
