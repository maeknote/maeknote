// What each app window shows. Windows are tracked by the id of their webContents.

import { webContents } from 'electron'
import type { WindowLaunchContext } from '../../shared/types'

export const windowLaunchContexts = new Map<number, WindowLaunchContext | null>()

export const windowWorkspaceContexts = new Map<number, string | null>()

// Last document format/byte-count opened per window, attached to crash diagnostics.
export const lastDocumentByWindow = new Map<
  number,
  { format: string | null; byteCount: number | null }
>()

let lastFocusedWindowId: number | null = null

export function getLastFocusedWindowId(): number | null {
  return lastFocusedWindowId
}

export function setLastFocusedWindowId(windowId: number | null): void {
  lastFocusedWindowId = windowId
}

let quitting = false

export function isQuitting(): boolean {
  return quitting
}

export function markQuitting(): void {
  quitting = true
}

export function sendToWindow(windowId: number, channel: string, payload: unknown): void {
  const target = webContents.fromId(windowId)
  if (target && !target.isDestroyed()) target.send(channel, payload)
}

export function sendToWorkspaceWindows(
  workspacePath: string,
  channel: string,
  payload: unknown,
  exceptWindowId?: number
): void {
  for (const [windowId, root] of windowWorkspaceContexts)
    if (root === workspacePath && windowId !== exceptWindowId)
      sendToWindow(windowId, channel, payload)
}
