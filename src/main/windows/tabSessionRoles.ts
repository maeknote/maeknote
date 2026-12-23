// Tab session ownership: at most one window per workspace may write tabs.json.
// Followers (other windows on the same workspace) restore tabs but do not save.

import { IPC_CHANNELS } from '../../shared/constants'
import type { TabSessionRole, TabSessionRoleChangedPayload } from '../../shared/types'
import {
  getLastFocusedWindowId,
  isWindowOpen,
  sendToWindow,
  windowWorkspaceContexts
} from './windowState'

export const tabSessionOwners = new Map<string, number>()

export function claimTabSessionRole(windowId: number, workspacePath: string): TabSessionRole {
  const existing = tabSessionOwners.get(workspacePath)
  if (existing === windowId) return 'owner'
  if (existing !== undefined) {
    if (isWindowOpen(existing)) return 'follower'
    // Stale entry — owner window was destroyed without releasing.
    tabSessionOwners.delete(workspacePath)
  }
  tabSessionOwners.set(workspacePath, windowId)
  return 'owner'
}

function findFollowerForWorkspace(workspacePath: string, excludeWindowId: number): number | null {
  const lastFocusedWindowId = getLastFocusedWindowId()
  // Prefer the most recently focused window if it matches.
  if (
    lastFocusedWindowId !== null &&
    lastFocusedWindowId !== excludeWindowId &&
    windowWorkspaceContexts.get(lastFocusedWindowId) === workspacePath &&
    isWindowOpen(lastFocusedWindowId)
  )
    return lastFocusedWindowId
  for (const [windowId, ws] of windowWorkspaceContexts.entries()) {
    if (windowId !== excludeWindowId && ws === workspacePath && isWindowOpen(windowId))
      return windowId
  }
  return null
}

export function sendTabSessionRoleChanged(
  windowId: number,
  payload: TabSessionRoleChangedPayload
): void {
  sendToWindow(windowId, IPC_CHANNELS.TAB_SESSION_ROLE_CHANGED, payload)
}

/**
 * Release a window's ownership of `workspacePath`. If it was the owner and
 * another window on the same workspace exists, promote that window and notify
 * its renderer so it can flip to "saving" mode.
 */
export function releaseTabSessionRole(windowId: number, workspacePath: string | null): void {
  if (!workspacePath) return
  if (tabSessionOwners.get(workspacePath) !== windowId) return
  tabSessionOwners.delete(workspacePath)
  const successor = findFollowerForWorkspace(workspacePath, windowId)
  if (successor !== null) {
    tabSessionOwners.set(workspacePath, successor)
    sendTabSessionRoleChanged(successor, { workspacePath, role: 'owner' })
  }
}
