import { type Dirent } from 'fs'
import { realpath, stat } from 'fs/promises'
import { isAbsolute, join, relative, sep } from 'path'
import { mapLimit } from './parallelWalk'

export type DirentKind = { kind: 'file' | 'dir'; isSymlink: boolean } | null

export async function resolveDirentKind(parent: string, entry: Dirent): Promise<DirentKind> {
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

/**
 * Kinds for every entry of several listings, in the same order. Plain entries
 * cost nothing; links need a `stat` of their target, and those run in
 * parallel. Following a link can be slow: on macOS a link to a path on
 * another machine (life-os has 567 into `/home/ec2-user/...`) takes 5–15 ms
 * per `stat` or `readlink`, which one at a time was 3 s of every scan.
 */
export async function resolveDirentKinds(
  listings: ReadonlyArray<{ parent: string; entries: readonly Dirent[] | null }>,
  limit: number
): Promise<DirentKind[][]> {
  const kinds = listings.map(({ entries }) =>
    new Array<DirentKind>(entries?.length ?? 0).fill(null)
  )
  const links: Array<{ listing: number; index: number }> = []
  listings.forEach(({ entries }, listing) =>
    entries?.forEach((entry, index) => {
      if (entry.isFile()) kinds[listing][index] = { kind: 'file', isSymlink: false }
      else if (entry.isDirectory()) kinds[listing][index] = { kind: 'dir', isSymlink: false }
      else if (entry.isSymbolicLink()) links.push({ listing, index })
    })
  )
  await mapLimit(links, limit, async ({ listing, index }) => {
    const { parent, entries } = listings[listing]
    kinds[listing][index] = await resolveDirentKind(parent, entries![index])
  })
  return kinds
}

export interface DirectoryGuard {
  /**
   * Canonical (real) path of a folder the walk may enter, or null when it
   * must not (gone, outside the workspace through an alias, or an internal
   * alias). Claims nothing, so many folders can be resolved at once.
   */
  resolve(path: string): Promise<string | null>
  /** First claim of a canonical path wins; false means it was entered already. */
  claim(canonical: string): boolean
  /** `resolve` then `claim`, for walks that visit one folder at a time. */
  enter(path: string): Promise<string | null>
}

/** One traversal owns this guard, so external aliases and cycles are visited once. */
export async function createDirectoryGuard(rootPath: string): Promise<DirectoryGuard> {
  const root = await realpath(rootPath)
  const visited = new Set<string>()
  const resolve = async (path: string): Promise<string | null> => {
    try {
      const target = await realpath(path)
      const rel = relative(root, target)
      const outside = rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)
      // A lexical path resolving elsewhere inside the workspace is an internal alias.
      if (!outside && relative(rootPath, path) !== rel) return null
      return target
    } catch {
      return null
    }
  }
  const claim = (canonical: string): boolean => {
    if (visited.has(canonical)) return false
    visited.add(canonical)
    return true
  }
  return {
    resolve,
    claim,
    async enter(path) {
      const target = await resolve(path)
      return target !== null && claim(target) ? target : null
    }
  }
}
