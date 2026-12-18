import { isOpenableFileName } from '@shared/previewFormats'
import type { FileNode } from '@shared/types'

/**
 * Files a note can link to: registered databases and every file that opens
 * as a note or preview tab. Folders and files that only open as
 * "unsupported" are left out.
 */
export function selectLinkTargets(files: FileNode[]): FileNode[] {
  return files.filter(
    (file) => file.isDatabase === true || (!file.isDir && isOpenableFileName(file.name))
  )
}

const linkTargetLists = new WeakMap<FileNode[], FileNode[]>()

/**
 * `selectLinkTargets`, cached per searchable-files array: the same array comes
 * back until the workspace changes, so the search index built on it is reused.
 */
export function getLinkTargets(files: FileNode[]): FileNode[] {
  const cached = linkTargetLists.get(files)
  if (cached) return cached
  const targets = selectLinkTargets(files)
  linkTargetLists.set(files, targets)
  return targets
}

/** 0: notes, databases and HTML pages. 1: every other openable file. */
export function linkTargetTier(file: FileNode): 0 | 1 {
  if (file.isDatabase) return 0
  const name = file.name.toLowerCase()
  return name.endsWith('.md') || name.endsWith('.html') || name.endsWith('.htm') ? 0 : 1
}

/**
 * Order for the empty query: recent files first (in recency order), then
 * tier 0, then tier 1. Each tier keeps the incoming (tree) order. The note
 * the picker was opened from is left out.
 */
export function orderEmptyState(
  targets: FileNode[],
  recentIds: readonly string[],
  sourcePath: string | null
): FileNode[] {
  const byId = new Map(targets.map((file) => [file.id, file]))
  const recents: FileNode[] = []
  const seen = new Set<string>(sourcePath ? [sourcePath] : [])
  for (const id of recentIds) {
    const file = byId.get(id)
    if (!file || seen.has(id)) continue
    recents.push(file)
    seen.add(id)
  }
  const primary: FileNode[] = []
  const other: FileNode[] = []
  for (const file of targets) {
    if (seen.has(file.id)) continue
    if (linkTargetTier(file) === 0) primary.push(file)
    else other.push(file)
  }
  return [...recents, ...primary, ...other]
}
