import { useEffect } from 'react'
import { useToast } from '@renderer/shared/components'
import { useUpdaterStore } from '../stores/updaterStore'

/**
 * Subscribes to auto-update events from the main process.
 * Updates shared store state and shows a toast only when download completes.
 * Call once at the app root (MainLayout).
 */
export function useAutoUpdate(): void {
  const { showToast } = useToast()

  useEffect(() => {
    const { setDownloading, setDownloaded } = useUpdaterStore.getState()

    const unsubAvailable = window.api.onUpdateAvailable(({ version }) => {
      setDownloading(version)
    })

    const unsubDownloaded = window.api.onUpdateDownloaded(({ version }) => {
      setDownloaded(version)
      showToast(`Update v${version} ready — restart to apply`, 'info', {
        label: 'Restart',
        onClick: () => {
          window.close()
        },
      })
    })

    return () => {
      unsubAvailable()
      unsubDownloaded()
    }
  }, [showToast])
}
