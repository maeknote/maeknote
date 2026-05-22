import { useEffect } from 'react'
import { useUpdaterStore } from '../stores/updaterStore'

/**
 * Subscribes to auto-update events from the main process.
 * Hydrates persisted update state and keeps it synced with main process updates.
 * Call once at the app root (MainLayout).
 */
export function useAutoUpdate(): void {
  useEffect(() => {
    const { applyPersistedState, setHydrated } = useUpdaterStore.getState()

    // Reset session-level dismissal state every app launch.
    useUpdaterStore.setState({ hiddenForSession: false })

    void window.api
      .getUpdateState()
      .then((result) => {
        if (result.success) {
          applyPersistedState(result.state)
        }
        setHydrated(true)
      })
      .catch(() => {
        setHydrated(true)
      })

    const unsubscribe = window.api.onUpdateStateChanged(({ state }) => {
      applyPersistedState(state)
    })

    return () => {
      unsubscribe()
    }
  }, [])
}
