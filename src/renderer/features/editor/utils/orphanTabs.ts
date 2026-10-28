// Pure selectors for orphan-tab detection, extracted so the "which tabs does
// this delete orphan / restore" logic can be unit tested without React or IPC.
//
// VS Code marks a text model orphaned when its file is DELETED and still gone
// 100ms later; an ADDED event for the same path clears it. Here the renderer
// confirms existence via `pathsExist` before deciding.

export interface OrphanTabInput {
  /** Tab id, which is its absolute file path. */
  id: string
  /** Current save conflict, if any. */
  conflict?: 'changed' | 'deleted'
}

/**
 * Tabs that should be marked orphaned: a tab whose path is covered by one of
 * the deleted paths AND whose file is confirmed missing. A tab already marked
 * `deleted` is skipped (no churn).
 */
export function selectOrphanedTabs(
  tabs: readonly OrphanTabInput[],
  deletedPaths: readonly string[],
  existsMap: Readonly<Record<string, boolean>>
): string[] {
  const result: string[] = []
  for (const tab of tabs) {
    if (tab.conflict === 'deleted') continue
    const covered = deletedPaths.some((path) => tab.id === path || tab.id.startsWith(path + '/'))
    if (!covered) continue
    // Only orphan when existence was checked and came back false.
    if (existsMap[tab.id] === false) result.push(tab.id)
  }
  return result
}

/**
 * Tabs whose deleted state should clear: a tab currently marked `deleted` whose
 * file exists again (confirmed present).
 */
export function selectRestoredTabs(
  tabs: readonly OrphanTabInput[],
  existsMap: Readonly<Record<string, boolean>>
): string[] {
  const result: string[] = []
  for (const tab of tabs) {
    if (tab.conflict !== 'deleted') continue
    if (existsMap[tab.id] === true) result.push(tab.id)
  }
  return result
}
