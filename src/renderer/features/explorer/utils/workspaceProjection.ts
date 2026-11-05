// Workspace projection - pure derivations from the raw scanner output.
//
// Kept separate from the store so the tree/search projections can be tested
// directly, without pulling in Zustand or React.

import type { DatabaseMeta, FileNode } from '@shared/types'
import { isHiddenRelativePath } from '@shared/hiddenPaths'
import { isWorkspaceDatabase } from '@shared/workspaceDatabase'
import { isWorkspaceSettingsPath } from './workspaceSettings'

/**
 * Build the set of absolute paths for each registered database folder. The
 * workspace database ("All notes", folder '') is not a tree node and is left out,
 * or every node would sit under a collapsed database.
 */
const databasePathsMemo = new WeakMap<DatabaseMeta[], { root: string; paths: Set<string> }>()
export function databaseAbsolutePaths(rootPath: string, databases: DatabaseMeta[]): Set<string> {
  const cached = databasePathsMemo.get(databases)
  if (cached?.root === rootPath) return cached.paths
  const set = new Set<string>()
  for (const db of databases) {
    if (isWorkspaceDatabase(db)) continue
    set.add(`${rootPath}/${db.folderPath.split('/').filter(Boolean).join('/')}`)
  }
  databasePathsMemo.set(databases, { root: rootPath, paths: set })
  return set
}

// Tree display order: regular folders → database folders → files.
function nodeTier(n: FileNode): 1 | 2 | 3 {
  if (!n.isDir) return 3
  return n.isDatabase ? 2 : 1
}

/**
 * Sort the tree, computing each node's collation key once.
 *
 * The obvious comparator lowercases both names on every comparison, so a sort
 * over N nodes lowercases O(N log N) times. Decorating first cuts that to N.
 *
 * `localeCompare` is kept deliberately: it weights punctuation differently from
 * code-point order, so a plain `<` comparison — while far faster — visibly
 * reorders the tree. Reusing an `Intl.Collator` was measured and is slower,
 * because V8 already caches one inside `localeCompare`.
 */
export function sortTreeNodes(nodes: FileNode[]): FileNode[] {
  const decorated = nodes.map((node) => ({
    node,
    tier: nodeTier(node),
    key: node.name.toLowerCase()
  }))

  decorated.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier
    return a.key.localeCompare(b.key)
  })

  const result = new Array<FileNode>(decorated.length)
  for (let i = 0; i < decorated.length; i += 1) result[i] = decorated[i].node
  return result
}

/**
 * Whether a strict ancestor of `nodeId` is a collapsed note-like folder.
 *
 * Walks the path upwards instead of testing every note-like folder as a
 * prefix, so the cost is the node's depth rather than the number of database
 * folders in the workspace.
 */
function hasCollapsedNoteLikeAncestor(
  nodeId: string,
  rootPath: string,
  noteLikePaths: Set<string>,
  browsingAsFolder: Set<string>
): boolean {
  if (noteLikePaths.size === 0) return false

  let current = nodeId
  while (current.length > rootPath.length) {
    const slash = current.lastIndexOf('/')
    if (slash <= 0) return false
    current = current.slice(0, slash)
    if (current.length < rootPath.length) return false
    if (noteLikePaths.has(current) && !browsingAsFolder.has(current)) return true
  }
  return false
}

export interface ProjectionOptions {
  /** When false, dot-prefixed paths are dropped unless listed in `shownHiddenPaths`. */
  showHiddenFiles?: boolean
  /** Workspace-relative hidden paths that stay visible while hidden files are off. */
  shownHiddenPaths?: readonly string[]
}

const EMPTY_SHOWN: ReadonlySet<string> = new Set()
const shownSetMemo = new WeakMap<readonly string[], ReadonlySet<string>>()

function shownSet(paths: readonly string[] | undefined): ReadonlySet<string> {
  if (!paths || paths.length === 0) return EMPTY_SHOWN
  let set = shownSetMemo.get(paths)
  if (!set) {
    set = new Set(paths)
    shownSetMemo.set(paths, set)
  }
  return set
}

/**
 * Whether `nodeId` below `rootPath` has a dot-prefixed segment that is not in
 * `shown`. Settings folders such as `.maek`, `.claude` and `.codex` count as hidden.
 */
export function isHiddenPath(
  nodeId: string,
  rootPath: string,
  shown: ReadonlySet<string> = EMPTY_SHOWN
): boolean {
  const relative = nodeId.startsWith(rootPath + '/') ? nodeId.slice(rootPath.length + 1) : nodeId
  return isHiddenRelativePath(relative, shown)
}

/**
 * Search-facing projection of the raw file list.
 *   - Includes every node (note-like folder children are NOT filtered out).
 *   - Database folder nodes are tagged so pickers can render the correct icon
 *     and route them through the database open intent.
 *   - The app-managed `.maek` folder is never searchable.
 *   - Browse-as-folder state is intentionally ignored: search always sees all files.
 */
export function deriveSearchableFiles(
  rawFiles: FileNode[],
  rootPath: string | null,
  databases: DatabaseMeta[],
  options: ProjectionOptions = {}
): FileNode[] {
  const dbAbsolutePaths = rootPath ? databaseAbsolutePaths(rootPath, databases) : new Set<string>()
  const hideHidden = options.showHiddenFiles === false && rootPath !== null
  const shown = shownSet(options.shownHiddenPaths)
  const result = rawFiles
    .filter((node) => !isWorkspaceSettingsPath(node.id, rootPath))
    .filter((node) => !hideHidden || !isHiddenPath(node.id, rootPath, shown))
    .map((node) => ({
      ...node,
      isDatabase: dbAbsolutePaths.has(node.id)
    }))
  return sortTreeNodes(result)
}

/**
 * Given raw scanner output + the list of registered databases,
 * produce the FileNode array that should be shown in the tree:
 *   - Folders whose paths match database folders get tagged.
 *   - Descendants of any collapsed database folder are filtered out.
 */
export function deriveVisibleFiles(
  rawFiles: FileNode[],
  rootPath: string | null,
  databases: DatabaseMeta[],
  browsingAsFolder: Set<string> = new Set(),
  options: ProjectionOptions = {}
): FileNode[] {
  if (!rootPath) return []
  const hideHidden = options.showHiddenFiles === false
  const shown = shownSet(options.shownHiddenPaths)

  const dbAbsolutePaths = databaseAbsolutePaths(rootPath, databases)

  // Determine which nodes should be hidden because an ancestor is a database folder.
  const result: FileNode[] = []
  for (const node of rawFiles) {
    if (hideHidden && isHiddenPath(node.id, rootPath, shown)) continue

    // The database folder itself stays visible; only its descendants collapse.
    if (hasCollapsedNoteLikeAncestor(node.id, rootPath, dbAbsolutePaths, browsingAsFolder)) continue

    if (dbAbsolutePaths.has(node.id)) {
      result.push({
        ...node,
        isDatabase: true,
        browseAsFolder: browsingAsFolder.has(node.id)
      })
    } else if (node.isDatabase) {
      // Node was previously marked but is no longer a registered database — clear the flag.
      result.push({ ...node, isDatabase: false })
    } else {
      result.push(node)
    }
  }
  return sortTreeNodes(result)
}
