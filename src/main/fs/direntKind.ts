import { type Dirent } from 'fs'
import { realpath, stat } from 'fs/promises'
import { isAbsolute, join, relative, sep } from 'path'

export async function resolveDirentKind(
  parent: string,
  entry: Dirent
): Promise<{ kind: 'file' | 'dir'; isSymlink: boolean } | null> {
  if (entry.isFile()) return { kind: 'file', isSymlink: false }
  if (entry.isDirectory()) return { kind: 'dir', isSymlink: false }
  if (!entry.isSymbolicLink()) return null
  try {
    const target = await stat(join(parent, entry.name))
    if (target.isDirectory()) return { kind: 'dir', isSymlink: true }
    if (target.isFile()) return { kind: 'file', isSymlink: true }
  } catch {
    /* Dangling or inaccessible links are omitted. */
  }
  return null
}

/** One traversal owns this guard, so external aliases and cycles are visited once. */
export async function createDirectoryGuard(
  rootPath: string
): Promise<(path: string) => Promise<boolean>> {
  const root = await realpath(rootPath)
  const visited = new Set<string>()
  return async (path) => {
    try {
      const target = await realpath(path)
      const rel = relative(root, target)
      const outside = rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)
      // A lexical path resolving elsewhere inside the workspace is an internal alias.
      if (!outside && relative(rootPath, path) !== rel) return false
      if (visited.has(target)) return false
      visited.add(target)
      return true
    } catch {
      return false
    }
  }
}
