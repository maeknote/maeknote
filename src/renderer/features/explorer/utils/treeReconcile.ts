// Tree Reconcile - Builds the folder list the main process compares with disk

import type { FileNode, ReconcileDirectory } from '@shared/types'

/** Upper bound per request; matches the main-process cap. */
export const RECONCILE_MAX_DIRECTORIES = 200

/**
 * Pair each folder with the child ids the tree currently holds for it.
 *
 * The workspace root always comes first. Folders that are no longer in the
 * tree are skipped: their removal is handled by their parent's comparison.
 */
export function collectReconcileDirectories(
  rawFiles: readonly FileNode[],
  rootPath: string,
  folderPaths: readonly string[],
  options: { includeRoot?: boolean; alwaysInclude?: readonly string[] } = {}
): ReconcileDirectory[] {
  const includeRoot = options.includeRoot ?? true
  const folders = new Set<string>()
  for (const node of rawFiles) if (node.isDir) folders.add(node.id)

  const wanted: string[] = []
  const seen = new Set<string>()
  if (includeRoot) {
    wanted.push(rootPath)
    seen.add(rootPath)
  }
  for (const path of [...(options.alwaysInclude ?? []), ...folderPaths]) {
    if (seen.has(path) || !folders.has(path)) continue
    seen.add(path)
    wanted.push(path)
    if (wanted.length >= RECONCILE_MAX_DIRECTORIES) break
  }
  if (wanted.length === 0) return []

  const children = new Map<string, string[]>()
  for (const path of wanted) children.set(path, [])
  for (const node of rawFiles) {
    const list = children.get(node.parent ?? rootPath)
    if (list) list.push(node.id)
  }

  return wanted.map((path) => ({ path, knownChildren: children.get(path) ?? [] }))
}
