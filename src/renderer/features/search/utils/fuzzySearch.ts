import { pathKey } from '@shared/pathKey'
import { searchWords } from '@shared/searchWords'
import Fuse, { type FuseResultMatch, type IFuseOptions } from 'fuse.js'
import type { FileNode } from '@shared/types'

export const SEARCH_TUNING = {
  threshold: 0.3,
  minMatchCharLength: 2,
  nameWeight: 0.7,
  pathWeight: 0.3,
  emptyStateRecentsLimit: 20
} as const

export interface IndexedFile extends FileNode {
  _path: string
}

export interface RankedResult {
  file: FileNode
  score: number
  matches: readonly FuseResultMatch[]
}

export function indexFiles(
  files: FileNode[],
  getRelativePath: (f: FileNode) => string
): IndexedFile[] {
  return files.map((f) => {
    const rel = getRelativePath(f)
    return { ...f, _path: rel ? `${rel}/${f.name}` : f.name }
  })
}

const FUSE_OPTIONS: IFuseOptions<IndexedFile> = {
  getFn: (file, path) => pathKey(path[0] === 'name' ? file.name : file._path),
  keys: [
    { name: 'name', weight: SEARCH_TUNING.nameWeight },
    { name: '_path', weight: SEARCH_TUNING.pathWeight }
  ],
  includeMatches: true,
  includeScore: true,
  threshold: SEARCH_TUNING.threshold,
  ignoreLocation: true,
  minMatchCharLength: SEARCH_TUNING.minMatchCharLength,
  // Whitespace-separated words must all match (AND); see `toFuseQuery`.
  useExtendedSearch: true
}

/**
 * Fuse extended-search pattern for the query's words. Each word is quoted so
 * Fuse reads it literally (`!`, `^`, `'`, `=`, `$` are not operators), and `|`
 * is escaped so it is not an OR. A word shorter than `minMatchCharLength`
 * cannot fuzzy-match, so it is matched as a plain substring instead.
 */
export function toFuseQuery(words: readonly string[]): string {
  return words
    .map((word) => {
      const escaped = word.replaceAll('|', '\\|')
      return word.length < SEARCH_TUNING.minMatchCharLength ? `'"${escaped}"` : `"${escaped}"`
    })
    .join(' ')
}

export function createFuse(indexed: IndexedFile[]): Fuse<IndexedFile> {
  return new Fuse(indexed, FUSE_OPTIONS)
}

export function scoreFiles(
  fuse: Fuse<IndexedFile>,
  query: string,
  getRecencyScore?: (fileId: string) => number
): RankedResult[] {
  const words = searchWords(query)
  if (words.length === 0) return []
  const raw = fuse.search(toFuseQuery(words)).map((r) => ({
    file: r.item as FileNode,
    score: r.score ?? 1,
    matches: (r.matches ?? []).map((match) => {
      const original = match.key === 'name' ? r.item.name : r.item._path
      if (original === pathKey(original)) return match
      // Fuse offsets refer to NFC text; map them back to the displayed disk spelling.
      const offsets: number[] = []
      for (let i = 0; i < original.length; i++) {
        const offset = pathKey(original.slice(0, i + 1)).length - 1
        if (offsets[offset] === undefined) offsets[offset] = i
      }
      return {
        ...match,
        value: original,
        indices: match.indices.map(([start, end]) => {
          const from = offsets[start] ?? start
          const to = end + 1 < offsets.length ? offsets[end + 1] - 1 : original.length - 1
          return [from, to] as [number, number]
        })
      }
    })
  }))
  if (!getRecencyScore) return raw
  // Tiebreaker: when fuse scores are (near-)equal, prefer higher recency.
  // Threshold 1e-6 catches Fuse's stable-sort ties without blending scores.
  raw.sort((a, b) => {
    if (Math.abs(a.score - b.score) > 1e-6) return a.score - b.score
    return getRecencyScore(b.file.id) - getRecencyScore(a.file.id)
  })
  return raw
}

export function getNameMatchIndices(matches: readonly FuseResultMatch[]): Array<[number, number]> {
  const nameMatch = matches.find((m) => m.key === 'name')
  return nameMatch ? nameMatch.indices.map(([s, e]) => [s, e + 1] as [number, number]) : []
}

export function getPathMatchIndices(
  matches: readonly FuseResultMatch[],
  relativePath: string
): Array<[number, number]> {
  const pathMatch = matches.find((m) => m.key === '_path')
  if (!pathMatch || !relativePath) return []
  const out: Array<[number, number]> = []
  for (const [s, e] of pathMatch.indices) {
    const end = e + 1
    if (end <= relativePath.length) out.push([s, end])
  }
  return out
}

function workspaceRelativeParent(file: FileNode, root: string | null): string {
  if (!root || !file.parent || file.parent === root) return ''
  return file.parent.startsWith(`${root}/`) ? file.parent.slice(root.length + 1) : file.parent
}

type SearchIndexCache = WeakMap<FileNode[], { root: string | null; fuse: Fuse<IndexedFile> }>

function cachedSearchIndex(
  cache: SearchIndexCache,
  files: FileNode[],
  root: string | null
): Fuse<IndexedFile> {
  const cached = cache.get(files)
  if (cached?.root === root) return cached.fuse
  const fuse = createFuse(indexFiles(files, (file) => workspaceRelativeParent(file, root)))
  cache.set(files, { root, fuse })
  return fuse
}

const workspaceSearchIndexes: SearchIndexCache = new WeakMap()
export function getWorkspaceSearchIndex(files: FileNode[], root: string | null): Fuse<IndexedFile> {
  return cachedSearchIndex(workspaceSearchIndexes, files, root)
}

/**
 * Index over a derived file list (such as link targets), cached per list
 * array so reopening a picker reuses it until the list changes.
 */
const subsetSearchIndexes: SearchIndexCache = new WeakMap()
export function getFileListSearchIndex(files: FileNode[], root: string | null): Fuse<IndexedFile> {
  return cachedSearchIndex(subsetSearchIndexes, files, root)
}
