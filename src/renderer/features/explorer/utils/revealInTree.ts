import { databaseAbsolutePaths } from './workspaceProjection'
import { getWorkspaceSettingsDefinitionByDirName } from './workspaceSettings'
import { useWorkspaceStore } from '../stores/workspaceStore'
import { useExplorerSettingsStore } from '../stores/explorerSettingsStore'
import { useBrowseAsFolderStore } from '../stores/browseAsFolderStore'
import { getTreeIndex } from './treeIndex'

export function revealInTree(path: string): string | null {
  const state = useWorkspaceStore.getState()
  if (!state.rootPath || !path.startsWith(`${state.rootPath}/`))
    return 'This file is outside the workspace.'
  const relative = path.slice(state.rootPath.length + 1)
  if (
    !useExplorerSettingsStore.getState().showHiddenFiles &&
    relative
      .split('/')
      .some((part) => part.startsWith('.') && !getWorkspaceSettingsDefinitionByDirName(part))
  ) {
    return 'Enable Show hidden files in the explorer menu to reveal this file.'
  }
  if (!getTreeIndex(state.rawFiles).has(path))
    return 'This file is not in the current file tree. Refresh the explorer and try again.'
  const databases = databaseAbsolutePaths(state.rootPath, state.databases)
  let parent = path.slice(0, path.lastIndexOf('/'))
  const raw = getTreeIndex(state.rawFiles)
  while (parent.length > state.rootPath.length) {
    const node = raw.get(parent)
    if (
      (databases.has(parent) || node?.isDatabase || node?.isMeeting || node?.isWorkspaceSettings) &&
      !useBrowseAsFolderStore.getState().isBrowsing(parent)
    )
      useBrowseAsFolderStore.getState().toggle(parent)
    parent = parent.slice(0, parent.lastIndexOf('/'))
  }
  state.refreshVisibleFiles()
  state.setFocusNodeId(path)
  return null
}
