import type { TabItem } from '../types'
import { createDatabaseTabOpenPayload } from '../utils/readFileView'
import { resolveTabOpenPayload } from '../utils/openFileTab'
import { useTabStore } from '../stores/tabStore'
import { flushEditBuffers } from './editBuffers'
import { closeCsv, hasCsvSession } from '@renderer/features/spreadsheet'
import { isEditableMarkdownTab, isTabDirty } from '../utils/frontmatter'
import { saveTabSession } from './tabSaveService'

let transition = 0
export async function activateView(id: string): Promise<boolean> {
  const sequence = ++transition
  const state = useTabStore.getState()
  const sessions = state.tabs.filter((tab) =>
    state.splitPanes.some((pane) => pane.activeTabId === tab.id)
  )
  try {
    await Promise.all(sessions.map((tab) => flushEditBuffers(tab.sessionId)))
  } catch {
    return false
  }
  if (sequence !== transition) return false
  useTabStore.getState().activateViewGroup(id)
  for (const tab of sessions) void saveTabSession(tab.sessionId)
  return true
}

export async function closeView(id: string): Promise<boolean> {
  return closeViews([id])
}

export async function closeViews(ids: string[]): Promise<boolean> {
  const state = useTabStore.getState()
  const closing = state.viewGroups.filter((view) => ids.includes(view.id))
  if (!closing.length) return true
  const documentIds = new Set(closing.flatMap((view) => view.panes.flatMap((pane) => pane.tabIds)))
  const documents = state.tabs.filter((tab) => documentIds.has(tab.id))
  try {
    await Promise.all(documents.map((tab) => flushEditBuffers(tab.sessionId)))
    const others = new Set(
      state.viewGroups
        .filter((view) => !ids.includes(view.id))
        .flatMap((view) => view.panes.flatMap((pane) => pane.tabIds))
    )
    const last = documents.filter(
      (tab) => !tab.isPopup && !(state.popupSessionRefs[tab.sessionId] > 0) && !others.has(tab.id)
    )
    const results = await Promise.all(
      last.map((tab) =>
        isEditableMarkdownTab(tab) ? saveTabSession(tab.sessionId) : Promise.resolve('clean')
      )
    )
    if (results.some((result) => !['clean', 'saved'].includes(result))) return false
    if (
      last.some((tab) => {
        const current = useTabStore.getState().tabs.find((item) => item.sessionId === tab.sessionId)
        return current && isTabDirty(current)
      })
    )
      return false
    for (const tab of last) if (hasCsvSession(tab.id) && !(await closeCsv(tab.id))) return false
    for (const view of closing) useTabStore.getState().closeViewGroup(view.id)
    return true
  } catch {
    return false
  }
}

export async function reopenView(): Promise<boolean> {
  const state = useTabStore.getState()
  const last = state.recentlyClosedViews.at(-1)
  if (!last) return state.reopenLastClosedTab()
  const results = await Promise.all(
    last.documents.map(async (tab): Promise<TabItem | null> => {
      const current = useTabStore
        .getState()
        .tabs.find((item) => item.sessionId === tab.sessionId || item.id === tab.id)
      if (current) return current
      const payload =
        tab.viewKind === 'database'
          ? createDatabaseTabOpenPayload()
          : await resolveTabOpenPayload(tab.id).catch(() => null)
      return payload
        ? {
            ...payload,
            id: tab.id,
            name: tab.name,
            parentName: tab.parentName,
            sessionId: tab.sessionId,
            previewNonce: tab.previewNonce,
            isEphemeral: false,
            savedBodyContent: payload.bodyContent,
            diskNormalizedBody: ''
          }
        : null
    })
  )
  if (useTabStore.getState().recentlyClosedViews.at(-1) !== last) return false
  return useTabStore.getState().reopenLastClosedTab(results.flatMap((tab) => (tab ? [tab] : [])))
}
