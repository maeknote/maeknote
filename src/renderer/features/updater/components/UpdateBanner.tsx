import type { ReactElement } from 'react'
import { Loader2, RefreshCw, RotateCcw } from 'lucide-react'
import { useUpdaterStore } from '../stores/updaterStore'

const buttonBase =
  'inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold bg-white/20 hover:bg-white/30 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed'

export function UpdateBanner(): ReactElement | null {
  const status = useUpdaterStore((s) => s.status)
  const version = useUpdaterStore((s) => s.targetVersion)
  const error = useUpdaterStore((s) => s.lastError)
  const bannerVisible = useUpdaterStore((s) => s.bannerVisible)
  const hiddenForSession = useUpdaterStore((s) => s.hiddenForSession)
  const hydrated = useUpdaterStore((s) => s.hydrated)
  const actionPending = useUpdaterStore((s) => s.actionPending)
  const checkForUpdatesNow = useUpdaterStore((s) => s.checkForUpdatesNow)
  const deferUpdate = useUpdaterStore((s) => s.deferUpdate)
  const restartToUpdate = useUpdaterStore((s) => s.restartToUpdate)

  const isDisplayStatus =
    status === 'available' ||
    status === 'checking' ||
    status === 'downloading' ||
    status === 'downloaded' ||
    status === 'error'

  if (!hydrated || hiddenForSession || !bannerVisible || !isDisplayStatus) {
    return null
  }

  const statusMessage = (() => {
    const versionLabel = version ? `v${version}` : 'new version'
    if (status === 'downloaded') return `Update ${versionLabel} is ready`
    if (status === 'checking') return 'Checking for updates...'
    if (status === 'downloading') return `Downloading update ${versionLabel}...`
    if (status === 'error') return error ?? 'Update failed'
    return `Update ${versionLabel} is available`
  })()

  const showInstallAction = status === 'downloaded'
  const showRetryAction = status === 'error'
  const isBusy = status === 'checking' || status === 'downloading' || actionPending

  return (
    <div className="fixed bottom-4 right-4 z-[90]">
      <div className="flex items-center gap-2 px-4 py-3 rounded-lg shadow-lg min-w-[260px] max-w-[420px] bg-neutral-700 text-white">
        <span className="flex-1 text-sm font-medium">{statusMessage}</span>

        {showInstallAction ? (
          <button
            onClick={() => void restartToUpdate()}
            disabled={actionPending}
            className={buttonBase}
          >
            <RotateCcw className="w-3 h-3" />
            Restart to Update
          </button>
        ) : (
          <button
            onClick={() => void checkForUpdatesNow()}
            disabled={isBusy}
            className={buttonBase}
          >
            {showRetryAction ? (
              <RefreshCw className="w-3 h-3" />
            ) : isBusy ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <RefreshCw className="w-3 h-3" />
            )}
            {showRetryAction ? 'Retry' : 'Update now'}
          </button>
        )}

        <button onClick={() => void deferUpdate()} disabled={actionPending} className={buttonBase}>
          Later
        </button>
      </div>
    </div>
  )
}
