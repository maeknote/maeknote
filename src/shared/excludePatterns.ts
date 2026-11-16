// Exclude patterns made from a concrete path. Explorer exclude patterns are
// globs (picomatch), and folder names often hold glob syntax ("[Draft]",
// "a+b", "(1)"), so a path is escaped before it becomes a pattern.

const GLOB_SPECIAL = /[\\*?[\]{}()!+@|]/g

/** Escapes glob syntax so `value` only matches itself. */
export function escapeGlob(value: string): string {
  return value.replace(GLOB_SPECIAL, (char) => `\\${char}`)
}

/**
 * Pattern that excludes exactly this folder and everything inside it.
 * `relativePath` is workspace-relative with '/' separators.
 */
export function folderExcludePattern(relativePath: string): string {
  return `${escapeGlob(relativePath.replace(/^\/+|\/+$/g, ''))}/`
}
