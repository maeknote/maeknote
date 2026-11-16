// Large folders that are almost all non-notes: candidates for an "exclude it?" hint.
//
// Every scanned entry costs time on each workspace open, and the explorer is
// for notes. A folder with thousands of files and next to no Markdown (build
// output, datasets, experiment results with a few run reports) is the main
// reason a large workspace opens slowly. The hint only suggests and says how
// many notes would be hidden; the user decides.

import type { FileNode } from '@shared/types'

/** Entries (files and folders, recursively) a folder needs before it is suggested. */
export const LARGE_FOLDER_MIN_ENTRIES = 10_000
/**
 * Largest share of `.md` files among a suggested folder's entries. Experiment
 * folders often hold a few reports among tens of thousands of outputs.
 */
export const LARGE_FOLDER_MAX_NOTE_SHARE = 0.001

export interface LargeFolderHint {
  /** Absolute folder path (the tree node id). */
  path: string
  /** Workspace-relative, '/'-separated path. */
  relativePath: string
  /** Entries inside the folder, recursively. */
  entries: number
  /** `.md` files inside the folder, recursively; excluding the folder hides them too. */
  notes: number
}

function relativeTo(rootPath: string, path: string): string {
  return path.startsWith(`${rootPath}/`) ? path.slice(rootPath.length + 1) : path
}

function isUnder(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}/`)
}

/**
 * Topmost folders with at least `minEntries` entries of which at most
 * `maxNoteShare` are `.md` files, largest first. Folders at or under a
 * dismissed path are never suggested, and neither is a folder inside another
 * suggestion.
 */
export function findLargeFolderHints(
  rawFiles: readonly FileNode[],
  rootPath: string,
  dismissed: readonly string[] = [],
  minEntries = LARGE_FOLDER_MIN_ENTRIES,
  maxNoteShare = LARGE_FOLDER_MAX_NOTE_SHARE
): LargeFolderHint[] {
  const folders = new Map<string, FileNode>()
  for (const node of rawFiles) if (node.isDir) folders.set(node.id, node)

  // Direct counts first, then roll up from the deepest folder to the root.
  const entries = new Map<string, number>()
  const notes = new Map<string, number>()
  for (const node of rawFiles) {
    const parent = node.parent
    if (!parent || !folders.has(parent)) continue
    entries.set(parent, (entries.get(parent) ?? 0) + 1)
    if (!node.isDir && node.name.toLowerCase().endsWith('.md'))
      notes.set(parent, (notes.get(parent) ?? 0) + 1)
  }
  const deepestFirst = [...folders.keys()].sort((a, b) => b.split('/').length - a.split('/').length)
  for (const id of deepestFirst) {
    const parent = folders.get(id)?.parent
    if (!parent || !folders.has(parent)) continue
    entries.set(parent, (entries.get(parent) ?? 0) + (entries.get(id) ?? 0))
    notes.set(parent, (notes.get(parent) ?? 0) + (notes.get(id) ?? 0))
  }

  const dismissedPaths = dismissed.map((path) => `${rootPath}/${path}`)
  const candidates = [...folders.keys()]
    .filter(
      (id) =>
        (entries.get(id) ?? 0) >= minEntries &&
        (notes.get(id) ?? 0) <= (entries.get(id) ?? 0) * maxNoteShare &&
        !dismissedPaths.some((path) => isUnder(id, path))
    )
    .sort((a, b) => a.length - b.length)

  const topmost: string[] = []
  for (const id of candidates) if (!topmost.some((outer) => isUnder(id, outer))) topmost.push(id)

  return topmost
    .map((id) => ({
      path: id,
      relativePath: relativeTo(rootPath, id),
      entries: entries.get(id) ?? 0,
      notes: notes.get(id) ?? 0
    }))
    .sort((a, b) => b.entries - a.entries)
}

/** The sentence after the folder name in the hint. */
export function describeHint(hint: Pick<LargeFolderHint, 'entries' | 'notes'>): string {
  const items = hint.entries.toLocaleString('en-US')
  const notes =
    hint.notes === 0 ? 'no notes' : `only ${hint.notes} ${hint.notes === 1 ? 'note' : 'notes'}`
  return `has ${items} items and ${notes}. Read it only when you open it, to open faster?`
}
