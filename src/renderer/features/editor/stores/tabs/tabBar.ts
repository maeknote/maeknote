// The tab bar: the order of views and the colored groups they can be put in.

import type { TabGroup } from '../../types'
import { pruneTabGroups, removeTabIdsFromGroups } from './helpers'
import type { TabStoreContext, TabBarSlice } from './types'

const TAB_GROUP_COLORS = ['#C04E3E', '#6B7280', '#2563EB', '#059669', '#D97706', '#7C3AED']

type TabBarItemSnapshot =
  | { type: 'tab'; id: string; tabIds: string[] }
  | { type: 'group'; id: string; tabIds: string[] }

function clampIndex(index: number, min: number, max: number): number {
  return Math.max(min, Math.min(index, max))
}

function buildTabBarItemsFromIds(
  tabIds: string[],
  groups: TabGroup[],
  validTabIds = tabIds
): TabBarItemSnapshot[] {
  const validTabIdSet = new Set(validTabIds)
  const groupByTabId = new Map<string, TabGroup>()
  for (const group of groups) {
    for (const tabId of group.tabIds) {
      groupByTabId.set(tabId, group)
    }
  }

  const renderedGroupIds = new Set<string>()
  const items: TabBarItemSnapshot[] = []

  for (const tabId of tabIds) {
    const group = groupByTabId.get(tabId)
    if (!group) {
      items.push({ type: 'tab', id: tabId, tabIds: [tabId] })
      continue
    }

    if (renderedGroupIds.has(group.id)) continue
    renderedGroupIds.add(group.id)
    items.push({
      type: 'group',
      id: group.id,
      tabIds: group.tabIds.filter((groupTabId) => validTabIdSet.has(groupTabId))
    })
  }

  return items.filter((item) => item.tabIds.length > 0)
}

function flattenTabBarItems(items: TabBarItemSnapshot[]): string[] {
  return items.flatMap((item) => item.tabIds)
}

function flattenVisibleIdsByGroups(
  tabIds: string[],
  groups: TabGroup[],
  validTabIds = tabIds
): string[] {
  return flattenTabBarItems(buildTabBarItemsFromIds(tabIds, groups, validTabIds))
}

function orderGroupsByVisiblePosition(groups: TabGroup[], visibleIds: string[]): TabGroup[] {
  const positionByGroupId = new Map<string, number>()
  buildTabBarItemsFromIds(visibleIds, groups).forEach((item, index) => {
    if (item.type === 'group') positionByGroupId.set(item.id, index)
  })

  return [...groups].sort(
    (a, b) =>
      (positionByGroupId.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
      (positionByGroupId.get(b.id) ?? Number.MAX_SAFE_INTEGER)
  )
}

export const createTabBarSlice = ({ get, set }: TabStoreContext): TabBarSlice => ({
  tabGroups: [],

  reorderTabs: (fromIndex, toIndex) => {
    const state = get()
    if (
      fromIndex < 0 ||
      fromIndex >= state.viewGroups.length ||
      toIndex < 0 ||
      toIndex >= state.viewGroups.length ||
      fromIndex === toIndex
    ) {
      return
    }

    const newTabs = [...state.viewGroups]
    const [moved] = newTabs.splice(fromIndex, 1)
    newTabs.splice(toIndex, 0, moved)
    set({ viewGroups: newTabs })
  },

  createTabGroup: (tabIds) => {
    const state = get()
    const validIds = Array.from(
      new Set(tabIds.filter((tabId) => state.viewGroups.some((tab) => tab.id === tabId)))
    )
    if (validIds.length < 1) return null

    const groupId = `group-${Date.now().toString(36)}`
    const color = TAB_GROUP_COLORS[state.tabGroups.length % TAB_GROUP_COLORS.length]
    const title = `Group ${state.tabGroups.length + 1}`
    const tabIdSet = new Set(validIds)

    set({
      tabGroups: [
        ...removeTabIdsFromGroups(state.tabGroups, tabIdSet),
        { id: groupId, title, color, tabIds: validIds, collapsed: false }
      ]
    })

    return groupId
  },

  moveTabToGroup: (tabId, groupId) => {
    const state = get()
    if (!state.viewGroups.some((tab) => tab.id === tabId)) return

    const withoutTab = removeTabIdsFromGroups(state.tabGroups, new Set([tabId]))
    if (!groupId) {
      set({ tabGroups: withoutTab })
      return
    }

    set({
      tabGroups: withoutTab.map((group) =>
        group.id === groupId ? { ...group, tabIds: [...group.tabIds, tabId] } : group
      )
    })
  },

  moveTabToBarPosition: (tabId, position) => {
    const state = get()
    if (!state.viewGroups.some((view) => view.id === tabId)) return

    const visibleIds = state.viewGroups.map((view) => view.id)
    const currentItems = buildTabBarItemsFromIds(visibleIds, state.tabGroups)
    const sourceItemIndex = currentItems.findIndex((item) => item.tabIds.includes(tabId))
    if (sourceItemIndex === -1) return

    const sourceItem = currentItems[sourceItemIndex]
    const withoutGroups = removeTabIdsFromGroups(state.tabGroups, new Set([tabId]))
    const withoutVisibleIds = visibleIds.filter((id) => id !== tabId)
    const itemsWithoutTab = buildTabBarItemsFromIds(withoutVisibleIds, withoutGroups)
    const adjustedPosition =
      sourceItem.type === 'tab' && position > sourceItemIndex ? position - 1 : position
    const insertIndex = clampIndex(adjustedPosition, 0, itemsWithoutTab.length)
    const nextItems = [...itemsWithoutTab]
    nextItems.splice(insertIndex, 0, { type: 'tab', id: tabId, tabIds: [tabId] })

    const nextVisibleIds = flattenTabBarItems(nextItems)
    set({
      viewGroups: nextVisibleIds.flatMap((id) => state.viewGroups.filter((view) => view.id === id)),
      tabGroups: orderGroupsByVisiblePosition(withoutGroups, nextVisibleIds)
    })
  },

  moveTabToGroupAtIndex: (tabId, groupId, index) => {
    const state = get()
    if (!state.viewGroups.some((view) => view.id === tabId)) return
    if (!state.tabGroups.some((group) => group.id === groupId)) return

    const nextGroups = state.tabGroups.map((group) => {
      const withoutTab = group.tabIds.filter((id) => id !== tabId)
      if (group.id !== groupId) {
        return { ...group, tabIds: withoutTab }
      }

      const insertIndex = clampIndex(index, 0, withoutTab.length)
      const nextTabIds = [...withoutTab]
      nextTabIds.splice(insertIndex, 0, tabId)
      return { ...group, tabIds: nextTabIds, collapsed: false }
    })

    const prunedGroups = pruneTabGroups(
      nextGroups,
      new Set(state.viewGroups.map((candidate) => candidate.id))
    )
    const visibleIds = state.viewGroups.map((view) => view.id)
    const nextVisibleIds = flattenVisibleIdsByGroups(
      visibleIds.filter((id) => id !== tabId),
      prunedGroups,
      visibleIds
    )

    set({
      viewGroups: nextVisibleIds.flatMap((id) => state.viewGroups.filter((view) => view.id === id)),
      tabGroups: orderGroupsByVisiblePosition(prunedGroups, nextVisibleIds)
    })
  },

  moveGroupToBarPosition: (groupId, position) => {
    const state = get()
    const group = state.tabGroups.find((candidate) => candidate.id === groupId)
    if (!group) return

    const visibleIds = state.viewGroups.map((view) => view.id)
    const currentItems = buildTabBarItemsFromIds(visibleIds, state.tabGroups)
    const sourceIndex = currentItems.findIndex(
      (item) => item.type === 'group' && item.id === groupId
    )
    if (sourceIndex === -1) return

    const groupItem: TabBarItemSnapshot = {
      type: 'group',
      id: group.id,
      tabIds: group.tabIds.filter((tabId) => visibleIds.includes(tabId))
    }
    if (groupItem.tabIds.length === 0) return

    const itemsWithoutGroup = currentItems.filter(
      (item) => !(item.type === 'group' && item.id === groupId)
    )
    const adjustedPosition = position > sourceIndex ? position - 1 : position
    const insertIndex = clampIndex(adjustedPosition, 0, itemsWithoutGroup.length)
    const nextItems = [...itemsWithoutGroup]
    nextItems.splice(insertIndex, 0, groupItem)
    const nextVisibleIds = flattenTabBarItems(nextItems)

    set({
      viewGroups: nextVisibleIds.flatMap((id) => state.viewGroups.filter((view) => view.id === id)),
      tabGroups: orderGroupsByVisiblePosition(state.tabGroups, nextVisibleIds)
    })
  },

  updateTabGroup: (groupId, updates) => {
    set((state) => ({
      tabGroups: state.tabGroups.map((group) =>
        group.id === groupId
          ? {
              ...group,
              ...updates,
              title: updates.title?.trim() || group.title
            }
          : group
      )
    }))
  },

  toggleTabGroupCollapsed: (groupId) => {
    set((state) => ({
      tabGroups: state.tabGroups.map((group) =>
        group.id === groupId ? { ...group, collapsed: !group.collapsed } : group
      )
    }))
  },

  ungroupTabs: (groupId) => {
    set((state) => ({
      tabGroups: state.tabGroups.filter((group) => group.id !== groupId)
    }))
  },

  setTabGroups: (groups) => {
    const validTabIds = new Set(get().viewGroups.map((tab) => tab.id))
    set({
      tabGroups: pruneTabGroups(
        groups.map((group) => ({ ...group })),
        validTabIds
      )
    })
  }
})
