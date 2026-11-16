// Backlinks Status Store - which workspaces' backlink index is being reconciled
//
// Main reconciles the index with disk when a window starts watching a
// workspace; lookups wait behind it. The Backlinks section shows "Updating…"
// meanwhile instead of looking empty.

import { create } from 'zustand'

interface BacklinksStatusState {
  /** Workspaces whose index main is reconciling right now. */
  updating: ReadonlySet<string>
}

export const useBacklinksStatusStore = create<BacklinksStatusState>()(() => ({
  updating: new Set<string>()
}))

let subscribed = false

function subscribe(): void {
  if (subscribed || typeof window === 'undefined' || !window.api?.onBacklinksStatus) return
  subscribed = true
  window.api.onBacklinksStatus(({ workspacePath, updating }) => {
    const current = useBacklinksStatusStore.getState().updating
    if (current.has(workspacePath) === updating) return
    const next = new Set(current)
    if (updating) next.add(workspacePath)
    else next.delete(workspacePath)
    useBacklinksStatusStore.setState({ updating: next })
  })
}

/** Whether the backlink index of `rootPath` is being brought in line with disk. */
export function useBacklinksUpdating(rootPath: string | null): boolean {
  subscribe()
  return useBacklinksStatusStore((s) => (rootPath ? s.updating.has(rootPath) : false))
}
