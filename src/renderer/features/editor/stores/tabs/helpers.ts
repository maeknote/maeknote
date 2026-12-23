import type { TabGroup } from '../../types'

export function createTabSessionId(): string {
  return `session-${crypto.randomUUID()}`
}

export const MAIN_PANE_ID = 'pane-main'

export function pruneTabGroups(groups: TabGroup[], validTabIds: Set<string>): TabGroup[] {
  return groups
    .map((group) => ({
      ...group,
      tabIds: group.tabIds.filter((tabId) => validTabIds.has(tabId))
    }))
    .filter((group) => group.tabIds.length > 0)
}

export function removeTabIdsFromGroups(groups: TabGroup[], tabIds: Set<string>): TabGroup[] {
  return groups
    .map((group) => ({
      ...group,
      tabIds: group.tabIds.filter((tabId) => !tabIds.has(tabId))
    }))
    .filter((group) => group.tabIds.length > 0)
}
