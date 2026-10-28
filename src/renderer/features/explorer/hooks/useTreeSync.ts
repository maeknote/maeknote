// useTreeSync - Keeps the file tree honest when the watcher misses events
//
// The watcher is the fast path. This hook is the safety net:
//   - compares visible folders with disk on window focus and every
//     RECONCILE_INTERVAL_MS while focused, and right after a folder expands;
//   - rescans the workspace when the watcher recovers from a crash;
//   - tells the user when the watcher gave up.

import { useToast } from '@renderer/shared/components'
import { useEffect, useRef } from 'react'
import { useWorkspaceStore } from '../stores/workspaceStore'
import { useWatchScopeStore } from '../stores/watchScopeStore'

const RECONCILE_INTERVAL_MS = 30_000
const FOCUS_MIN_GAP_MS = 3_000
const EXPAND_DEBOUNCE_MS = 300

type ShowToast = (message: string, type: 'success' | 'error' | 'info') => void

export function useTreeSync(showToast: ShowToast): void {
  const { upsertToast, dismissToast } = useToast()
  const health = useRef<{ degraded: boolean; roots: string[] }>({ degraded: false, roots: [] })
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const expandedFolderPaths = useWatchScopeStore((s) => s.expandedFolderPaths)
  const showToastRef = useRef(showToast)
  showToastRef.current = showToast

  // Watcher health.
  useEffect(() => {
    health.current = { degraded: false, roots: [] }
    if (!rootPath) return
    const busyId = `watch-sync-${rootPath}`
    const unsubscribe = window.api.onWatchStatus((event) => {
      if (event.rootPath !== useWorkspaceStore.getState().rootPath) return
      if (
        event.status === 'recovered' ||
        event.status === 'rootRestored' ||
        event.status === 'resync'
      ) {
        if (event.status === 'rootRestored') useWorkspaceStore.getState().setRootStatus('ok')
        void useWorkspaceStore.getState().rescanWorkspace()
        return
      }
      if (event.status === 'busy') {
        upsertToast({
          id: busyId,
          message: 'Syncing changes from disk…',
          type: 'info',
          loading: true
        })
      }
      if (event.status === 'idle' || event.status === 'rootMissing' || event.status === 'stopped')
        dismissToast(busyId)
      if (event.status === 'degraded') {
        if (!health.current.degraded)
          showToastRef.current(
            'Live updates are limited. The tree refreshes open folders every 10 seconds and when you return to the window.',
            'info'
          )
        health.current = { degraded: true, roots: event.degradedRoots ?? [] }
      }
      if (event.status === 'rootMissing') {
        useWorkspaceStore.getState().setRootStatus('missing')
        return
      }
      if (event.status === 'stopped') {
        showToastRef.current('File watching stopped. Use Refresh to update the tree.', 'error')
      }
    })
    return () => {
      unsubscribe()
      dismissToast(busyId)
    }
  }, [rootPath, upsertToast, dismissToast])

  // Focus and interval comparisons of the root and every expanded folder.
  useEffect(() => {
    if (!rootPath) return
    let running = false
    let lastRun = Date.now()

    const run = (): void => {
      if (running || document.hidden) return
      // The root folder is gone; the watch service is polling for its return.
      if (useWorkspaceStore.getState().rootStatus === 'missing') return
      // Don't reconcile while the user is renaming inline; note it and run once
      // editing ends.
      if (useWorkspaceStore.getState().treeEditing) {
        useWorkspaceStore.setState({ refreshAfterEditing: true })
        return
      }
      running = true
      lastRun = Date.now()
      const folders = useWatchScopeStore.getState().expandedFolderPaths
      void useWorkspaceStore
        .getState()
        .reconcileFolders(folders, { alwaysInclude: health.current.roots })
        .finally(() => {
          running = false
        })
    }

    const onFocus = (): void => {
      if (Date.now() - lastRun >= FOCUS_MIN_GAP_MS) run()
    }
    const interval = setInterval(() => {
      const intervalMs = health.current.degraded ? 10_000 : RECONCILE_INTERVAL_MS
      if (document.hasFocus() && Date.now() - lastRun >= intervalMs) run()
    }, 1000)

    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(interval)
      window.removeEventListener('focus', onFocus)
    }
  }, [rootPath])

  // A folder that just expanded may hold changes the watcher was not watching
  // (large workspaces only watch one level below expanded folders).
  const previousExpandedRef = useRef<ReadonlySet<string>>(new Set())
  const pendingOpenedRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    if (!rootPath) {
      previousExpandedRef.current = new Set()
      pendingOpenedRef.current.clear()
      return
    }
    const previous = previousExpandedRef.current
    previousExpandedRef.current = new Set(expandedFolderPaths)
    for (const path of expandedFolderPaths) {
      if (!previous.has(path)) pendingOpenedRef.current.add(path)
    }
    if (pendingOpenedRef.current.size === 0) return
    // Debounced: a burst of expands becomes one request.
    const timer = setTimeout(() => {
      const opened = Array.from(pendingOpenedRef.current)
      pendingOpenedRef.current.clear()
      void useWorkspaceStore.getState().reconcileFolders(opened, { includeRoot: false })
    }, EXPAND_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [rootPath, expandedFolderPaths])
}
