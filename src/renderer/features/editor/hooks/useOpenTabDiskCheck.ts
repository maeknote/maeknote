import { useEffect } from 'react'
import { useWorkspaceStore } from '../../explorer/stores/workspaceStore'
import { useTabStore } from '../stores/tabStore'
import { checkOpenTabsFromDisk, visibleDiskCheckTabIds } from '../services/openTabDiskCheck'
import { recordAsyncLoadError } from '@renderer/shared/diagnostics/diagnostics'

/** Check only visible panes; hidden tabs are checked when activated. */
export function useOpenTabDiskCheck(): void {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let disposed = false
    const visibleIds = visibleDiskCheckTabIds
    const schedule = (): void => {
      if (document.visibilityState === 'hidden') return
      clearTimeout(timer)
      timer = setTimeout(() => {
        void checkOpenTabsFromDisk(() => disposed).catch((error) =>
          recordAsyncLoadError('disk-check', error)
        )
      }, 150)
    }
    let previous = visibleIds().join('\0')
    const unsubscribe = useTabStore.subscribe(() => {
      const next = visibleIds().join('\0')
      if (next !== previous) {
        previous = next
        schedule()
      }
    })
    const unsubscribeWorkspace = useWorkspaceStore.subscribe((state, previous) => {
      if (state.rootPath !== previous.rootPath || state.treeStatus !== previous.treeStatus)
        schedule()
    })
    const unsubscribeWatch = window.api.onWatchStatus?.((event) => {
      if (
        event.rootPath === useWorkspaceStore.getState().rootPath &&
        ['recovered', 'resync', 'rootRestored'].includes(event.status)
      )
        schedule()
    })
    const interval = setInterval(schedule, 5000)
    window.addEventListener('focus', schedule)
    document.addEventListener('visibilitychange', schedule)
    schedule()
    return () => {
      disposed = true
      clearTimeout(timer)
      unsubscribe()
      unsubscribeWorkspace()
      unsubscribeWatch?.()
      clearInterval(interval)
      window.removeEventListener('focus', schedule)
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [])
}
