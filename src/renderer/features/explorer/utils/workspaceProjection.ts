// Workspace projection - pure derivations from the raw scanner output.
//
// Kept separate from the store so the tree/search projections can be tested
// directly, without pulling in Zustand or React.

import type { DatabaseMeta, FileNode } from '@shared/types'
import {
  getWorkspaceSettingsDefinitionByDirName,
  getWorkspaceSettingsRootPath,
  isWorkspaceSettingsPath
} from './workspaceSettings'

/** Build the set of absolute paths for each registered database folder. */
const databasePathsMemo = new WeakMap<DatabaseMeta[], { root: string; paths: Set<string> }>()
export function databaseAbsolutePaths(rootPath: string, databases: DatabaseMeta[]): Set<string> {
  const cached = databasePathsMemo.get(databases)
  if (cached?.root === rootPath) return cached.paths
  const set = new Set<string>()
  for (const db of databases) {
    const normalized = db.folderPath.split('/').filter(Boolean).join('/')
    set.add(normalized ? `${rootPath}/${normalized}` : rootPath)
  }
  databasePathsMemo.set(databases, { root: rootPath, paths: set })
  return set
}

function meetingAbsolutePaths(rawFiles: FileNode[]): Set<string> {
  const set = new Set<string>()
  for (const node of rawFiles) {
    if (node.isDir && node.isMeeting) {
      set.add(node.id)
    }
  }
  return set
}

// Tree display order: workspace settings → regular folders → note-like folders → files.
function nodeTier(n: FileNode): 0 | 1 | 2 | 3 {
  if (n.isWorkspaceSettings) return 0
  if (!n.isDir) return 3
  return n.isDatabase || n.isMeeting ? 2 : 1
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
    // Only meaningful within tier 0; every other tier shares the value, so the
    // comparison below falls through to the name key exactly as before.
    settingsOrder: node.isWorkspaceSettings
      ? (getWorkspaceSettingsDefinitionByDirName(node.name)?.order ?? Number.MAX_SAFE_INTEGER)
      : 0,
    key: node.name.toLowerCase()
  }))

  decorated.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier
    if (a.settingsOrder !== b.settingsOrder) return a.settingsOrder - b.settingsOrder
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
 * and meeting folders in the workspace.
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
  /** When false, dot-prefixed paths are dropped (settings folders are kept). */
  showHiddenFiles?: boolean
}

/**
 * Whether any segment of `nodeId` below `rootPath` starts with a dot.
 * Workspace settings folders (`.maek`, `.claude`, `.codex`) are not "hidden":
 * they have their own projection and stay visible.
 */
export function isHiddenPath(nodeId: string, rootPath: string): boolean {
  if (isWorkspaceSettingsPath(nodeId, rootPath)) return false
  const relative = nodeId.startsWith(rootPath + '/') ? nodeId.slice(rootPath.length + 1) : nodeId
  for (const segment of relative.split('/')) {
    if (segment.startsWith('.')) return true
  }
  return false
}

/**
 * Search-facing projection of the raw file list.
 *   - Includes every node (note-like folder children are NOT filtered out).
 *   - Database and meeting folder nodes are tagged so pickers can render the
 *     correct icon and route them through the right open intent.
 *   - Browse-as-folder state is intentionally ignored: search always sees all files.
 */
export function deriveSearchableFiles(
  rawFiles: FileNode[],
  rootPath: string | null,
  databases: DatabaseMeta[],
  options: ProjectionOptions = {}
): FileNode[] {
  const dbAbsolutePaths = rootPath ? databaseAbsolutePaths(rootPath, databases) : new Set<string>()
  const meetingPaths = meetingAbsolutePaths(rawFiles)
  const hideHidden = options.showHiddenFiles === false && rootPath !== null
  const result = rawFiles
    .filter((node) => !isWorkspaceSettingsPath(node.id, rootPath))
    .filter((node) => !hideHidden || !isHiddenPath(node.id, rootPath))
    .map((node) => ({
      ...node,
      isDatabase: dbAbsolutePaths.has(node.id),
      isMeeting: meetingPaths.has(node.id)
    }))
  return sortTreeNodes(result)
}

/**
 * Given raw scanner output + the list of registered databases,
 * produce the FileNode array that should be shown in the tree:
 *   - Folders whose paths match note-like folders get tagged.
 *   - Descendants of any collapsed note-like folder are filtered out.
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

  const dbAbsolutePaths = databaseAbsolutePaths(rootPath, databases)
  const meetingPaths = meetingAbsolutePaths(rawFiles)
  // Both kinds collapse identically, so one lookup set serves the ancestor walk.
  const noteLikePaths = new Set<string>([...dbAbsolutePaths, ...meetingPaths])

  // Determine which nodes should be hidden because an ancestor is a note-like folder.
  const result: FileNode[] = []
  for (const node of rawFiles) {
    if (hideHidden && isHiddenPath(node.id, rootPath)) continue
    const settingsPath = isWorkspaceSettingsPath(node.id, rootPath)
    const isWorkspaceSettingsRoot = node.isWorkspaceSettings === true
    if (settingsPath && !isWorkspaceSettingsRoot) {
      const settingsRootId = getWorkspaceSettingsRootPath(node.id, rootPath)
      if (!settingsRootId || !browsingAsFolder.has(settingsRootId)) continue
    }

    // The note-like folder itself stays visible; only its descendants collapse.
    if (hasCollapsedNoteLikeAncestor(node.id, rootPath, noteLikePaths, browsingAsFolder)) continue

    if (isWorkspaceSettingsRoot) {
      result.push({ ...node, browseAsFolder: browsingAsFolder.has(node.id) })
    } else if (dbAbsolutePaths.has(node.id) || meetingPaths.has(node.id)) {
      result.push({
        ...node,
        isDatabase: dbAbsolutePaths.has(node.id),
        isMeeting: meetingPaths.has(node.id),
        browseAsFolder: browsingAsFolder.has(node.id)
      })
    } else if (node.isDatabase || node.isMeeting) {
      // Node was previously marked but no longer in the note-like list — clear the flag.
      result.push({ ...node, isDatabase: false, isMeeting: false })
    } else {
      result.push(node)
    }
  }
  return sortTreeNodes(result)
}
