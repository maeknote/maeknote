import { databaseAbsolutePaths, isHiddenPath } from './workspaceProjection'
import { useWorkspaceStore } from '../stores/workspaceStore'
import { useExplorerSettingsStore } from '../stores/explorerSettingsStore'
import { useBrowseAsFolderStore } from '../stores/browseAsFolderStore'
import { getTreeIndex } from './treeIndex'

export function revealInTree(path: string): string | null {
  const state = useWorkspaceStore.getState()
  if (!state.rootPath || !path.startsWith(`${state.rootPath}/`))
    return 'This file is outside the workspace.'
  const { showHiddenFiles, shownHiddenPaths } = useExplorerSettingsStore.getState()
  if (!showHiddenFiles && isHiddenPath(path, state.rootPath, new Set(shownHiddenPaths))) {
    return 'Show this hidden item in Settings > Workspace to reveal it.'
  }
  if (!getTreeIndex(state.rawFiles).has(path))
    return 'This file is not in the current file tree. Refresh the explorer and try again.'
  const databases = databaseAbsolutePaths(state.rootPath, state.databases)
  let parent = path.slice(0, path.lastIndexOf('/'))
  const raw = getTreeIndex(state.rawFiles)
  while (parent.length > state.rootPath.length) {
    const node = raw.get(parent)
    if (
      (databases.has(parent) || node?.isDatabase) &&
      !useBrowseAsFolderStore.getState().isBrowsing(parent)
    )
      useBrowseAsFolderStore.getState().toggle(parent)
    parent = parent.slice(0, parent.lastIndexOf('/'))
  }
  state.refreshVisibleFiles()
  state.setFocusNodeId(path)
  return null
}
