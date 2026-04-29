import type { TabSessionRole } from '@shared/types'

/**
 * Module-scoped registry of this window's tab-session role per workspace.
 *
 * Shared between `useTabPersistence` (decides whether to save) and
 * `useTabBridge` (decides whether to flush on workspace switch). Main process
 * is the source of truth — entries here are populated by `getTabSessionRole`
 * queries and by `onTabSessionRoleChanged` push events.
 */
const roleByWorkspace = new Map<string, TabSessionRole>()

export function getTabSessionRole(workspacePath: string): TabSessionRole | null {
  return roleByWorkspace.get(workspacePath) ?? null
}

export function setTabSessionRole(workspacePath: string, role: TabSessionRole): void {
  roleByWorkspace.set(workspacePath, role)
}

export function clearTabSessionRole(workspacePath: string): void {
  roleByWorkspace.delete(workspacePath)
}

export function isTabSessionOwner(workspacePath: string | null): boolean {
  if (!workspacePath) return false
  return roleByWorkspace.get(workspacePath) === 'owner'
}
