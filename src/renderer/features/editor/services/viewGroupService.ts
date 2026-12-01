import type { TabItem } from '../types'
import { createDatabaseTabOpenPayload } from '../utils/readFileView'
import { resolveTabOpenPayload } from '../utils/openFileTab'
import { useTabStore } from '../stores/tabStore'
import { discardEditBuffers, flushEditBuffers } from './editBuffers'
import { closeCsv, hasCsvSession } from '@renderer/features/spreadsheet'
import { isEditableMarkdownTab, isTabDirty } from '../utils/frontmatter'
import { confirmDiscardTabEdits, findTabBySession, saveTabSession } from './tabSaveService'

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

export type CloseViewResult =
  | { status: 'closed' }
  | { status: 'cancelled' }
  | { status: 'failed'; reason: 'conflict' | 'error' }

export async function closeView(id: string): Promise<CloseViewResult> {
  return closeViews([id])
}

export async function closeViews(ids: string[]): Promise<CloseViewResult> {
  const state = useTabStore.getState()
  const closing = state.viewGroups.filter((view) => ids.includes(view.id))
  if (!closing.length) return { status: 'closed' }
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
      last.map(async (tab) => ({
        sessionId: tab.sessionId,
        outcome: isEditableMarkdownTab(tab) ? await saveTabSession(tab.sessionId) : 'clean'
      }))
    )
    const discardApprovals = new Map<string, TabItem>()
    for (const { sessionId, outcome } of results) {
      if (outcome === 'clean' || outcome === 'saved') continue
      const current = findTabBySession(sessionId)
      if (outcome !== 'conflict' || current?.saveState?.conflict !== 'deleted')
        return { status: 'failed', reason: outcome === 'conflict' ? 'conflict' : 'error' }
      if (!confirmDiscardTabEdits(current)) return { status: 'cancelled' }
      discardApprovals.set(sessionId, current)
    }
    for (const tab of last)
      if (hasCsvSession(tab.id) && !(await closeCsv(tab.id)))
        return { status: 'failed', reason: 'error' }
    if (
      last.some((tab) => {
        const current = findTabBySession(tab.sessionId)
        return current && isTabDirty(current) && discardApprovals.get(tab.sessionId) !== current
      })
    )
      return { status: 'failed', reason: 'error' }
    for (const sessionId of discardApprovals.keys()) discardEditBuffers(sessionId)
    for (const view of closing) useTabStore.getState().closeViewGroup(view.id)
    return { status: 'closed' }
  } catch {
    return { status: 'failed', reason: 'error' }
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
