// Tabs are identified by file path, so a rename or move rewrites every place that holds one.

import { isPathAtOrUnder, rebasePath } from '@shared/pathKey'
import { rebaseCsv } from '@renderer/features/spreadsheet'
import type { PersistedViewGroup } from '@shared/types'
import { useHeadingCollapseStore } from '.././headingCollapseStore'
import type { TabStoreContext, PathsSlice } from './types'

function remapViewGroup(
  group: PersistedViewGroup,
  oldPath: string,
  newPath: string
): PersistedViewGroup {
  const remap = (id: string): string => rebasePath(id, oldPath, newPath)
  return {
    ...group,
    panes: group.panes.map((pane) => ({
      ...pane,
      tabIds: pane.tabIds.map(remap),
      activeTabId: pane.activeTabId ? remap(pane.activeTabId) : null
    }))
  }
}

export const createPathsSlice = ({ get, set }: TabStoreContext): PathsSlice => ({
  getTabsUnderPath: (pathPrefix) => {
    const state = get()
    return state.tabs.filter((t) => isPathAtOrUnder(t.id, pathPrefix))
  },

  renameTab: (oldId, newId, newName) => {
    const state = get()
    const nextScrollPositions = { ...state.scrollPositionsByTabId }
    const nextPreviewScales = { ...state.previewScalesByTabId }
    if (Object.prototype.hasOwnProperty.call(nextScrollPositions, oldId)) {
      nextScrollPositions[newId] = nextScrollPositions[oldId]
      delete nextScrollPositions[oldId]
    }
    if (Object.prototype.hasOwnProperty.call(nextPreviewScales, oldId)) {
      nextPreviewScales[newId] = nextPreviewScales[oldId]
      delete nextPreviewScales[oldId]
    }
    useHeadingCollapseStore.getState().movePath(oldId, newId)

    set({
      tabs: state.tabs.map((t) => (t.id === oldId ? { ...t, id: newId, name: newName } : t)),
      activeTabId: state.activeTabId === oldId ? newId : state.activeTabId,
      viewGroups: state.viewGroups.map((group) => remapViewGroup(group, oldId, newId)),
      splitPanes: state.splitPanes.map((pane) => ({
        ...pane,
        tabIds: pane.tabIds.map((tabId) => (tabId === oldId ? newId : tabId)),
        activeTabId: pane.activeTabId === oldId ? newId : pane.activeTabId
      })),
      tabGroups: state.tabGroups.map((group) => ({
        ...group,
        tabIds: group.tabIds.map((tabId) => (tabId === oldId ? newId : tabId))
      })),
      scrollPositionsByTabId: nextScrollPositions,
      previewScalesByTabId: nextPreviewScales
    })
  },

  rebasePaths: (oldPrefix, newPrefix) => {
    rebaseCsv(oldPrefix, newPrefix)
    const state = get()
    const newTabs = state.tabs.map((t) => {
      // Match exact path or children (oldPrefix + '/')
      if (isPathAtOrUnder(t.id, oldPrefix)) {
        const newId = rebasePath(t.id, oldPrefix, newPrefix)
        const lastSlash = newId.lastIndexOf('/')
        const newName = lastSlash === -1 ? newId : newId.slice(lastSlash + 1)
        const parentPath = lastSlash === -1 ? '' : newId.slice(0, lastSlash)
        const parentSlash = parentPath.lastIndexOf('/')
        const newParentName = parentSlash === -1 ? parentPath : parentPath.slice(parentSlash + 1)
        return {
          ...t,
          id: newId,
          name: newName,
          parentName: newParentName
        }
      }
      return t
    })

    let newActiveTabId = state.activeTabId
    if (newActiveTabId && isPathAtOrUnder(newActiveTabId, oldPrefix)) {
      newActiveTabId = rebasePath(newActiveTabId, oldPrefix, newPrefix)
    }

    const nextScrollPositions: Record<string, number> = {}
    for (const [tabId, scrollTop] of Object.entries(state.scrollPositionsByTabId)) {
      if (isPathAtOrUnder(tabId, oldPrefix)) {
        const newId = rebasePath(tabId, oldPrefix, newPrefix)
        nextScrollPositions[newId] = scrollTop
      } else {
        nextScrollPositions[tabId] = scrollTop
      }
    }

    const nextPreviewScales: Record<string, number> = {}
    for (const [tabId, scale] of Object.entries(state.previewScalesByTabId)) {
      if (isPathAtOrUnder(tabId, oldPrefix)) {
        const newId = rebasePath(tabId, oldPrefix, newPrefix)
        nextPreviewScales[newId] = scale
      } else {
        nextPreviewScales[tabId] = scale
      }
    }

    // Folds belong to notes, open or not: move every one under the prefix.
    useHeadingCollapseStore.getState().movePath(oldPrefix, newPrefix)

    set({
      tabs: newTabs,
      viewGroups: state.viewGroups.map((group) => remapViewGroup(group, oldPrefix, newPrefix)),
      activeTabId: newActiveTabId,
      splitPanes: state.splitPanes.map((pane) => ({
        ...pane,
        tabIds: pane.tabIds.map((tabId) =>
          isPathAtOrUnder(tabId, oldPrefix) ? rebasePath(tabId, oldPrefix, newPrefix) : tabId
        ),
        activeTabId:
          pane.activeTabId && isPathAtOrUnder(pane.activeTabId, oldPrefix)
            ? rebasePath(pane.activeTabId, oldPrefix, newPrefix)
            : pane.activeTabId
      })),
      tabGroups: state.tabGroups.map((group) => ({
        ...group,
        tabIds: group.tabIds.map((tabId) =>
          isPathAtOrUnder(tabId, oldPrefix) ? rebasePath(tabId, oldPrefix, newPrefix) : tabId
        )
      })),
      scrollPositionsByTabId: nextScrollPositions,
      previewScalesByTabId: nextPreviewScales
    })
  }
})
