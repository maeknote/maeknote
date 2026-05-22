import type { ReactElement } from 'react'
import { useState, useEffect } from 'react'
import { Mail, Globe, MessageCircle, RefreshCw, Loader2, RotateCcw } from 'lucide-react'
import {
  useUpdaterStore,
  useUpdateStatus,
  useUpdateVersion,
  useUpdateError
} from '@renderer/features/updater'

function DiscordLogo({ className }: { className?: string }): ReactElement {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
    </svg>
  )
}

const LINKS = [
  {
    icon: Globe,
    label: 'Website',
    description: 'maeknote.com',
    href: 'https://maeknote.com'
  },
  {
    icon: DiscordLogo,
    label: 'Discord Community',
    description: 'Join our Discord community',
    href: 'https://discord.com/invite/Ep5mv4fTxA'
  },
  {
    icon: Mail,
    label: 'Contact',
    description: 'maeknote@gmail.com',
    href: 'mailto:maeknote@gmail.com'
  },
  {
    icon: MessageCircle,
    label: 'Feedback',
    description: 'Share your thoughts',
    href: 'mailto:maeknote@gmail.com'
  }
]

export function AboutPage(): ReactElement {
  const [appVersion, setAppVersion] = useState('')
  const status = useUpdateStatus()
  const updateVersion = useUpdateVersion()
  const updateError = useUpdateError()
  const actionPending = useUpdaterStore((s) => s.actionPending)
  const checkForUpdatesNow = useUpdaterStore((s) => s.checkForUpdatesNow)
  const deferUpdate = useUpdaterStore((s) => s.deferUpdate)
  const restartToUpdate = useUpdaterStore((s) => s.restartToUpdate)

  useEffect(() => {
    window.api.getAppVersion().then(setAppVersion)
  }, [])

  return (
    <div className="space-y-6">
      {/* App Info */}
      <section className="text-center py-4">
        <h3 className="text-lg font-semibold text-neutral-ink">MaekNote</h3>
        <p className="text-xs text-muted-text mt-1">
          {appVersion ? `Version ${appVersion}` : '\u00A0'}
        </p>
        <div className="mt-3 flex flex-col items-center gap-1.5">
          <UpdateControls
            status={status}
            version={updateVersion}
            error={updateError}
            actionPending={actionPending}
            onCheck={() => void checkForUpdatesNow()}
            onLater={() => void deferUpdate()}
            onRestart={() => void restartToUpdate()}
          />
        </div>
      </section>

      {/* Links */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Links</h3>
        <div className="space-y-1">
          {LINKS.map(({ icon: Icon, label, description, href }) => (
            <a
              key={label}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-input-bg)] hover:bg-[var(--color-overlay-bg)] transition-colors group"
            >
              <Icon className="w-4 h-4 text-muted-text shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-neutral-ink group-hover:text-neutral-ink">{label}</p>
                <p className="text-xs text-muted-text">{description}</p>
              </div>
            </a>
          ))}
        </div>
      </section>

      {/* Legal */}
      <section>
        <p className="text-xs text-muted-text text-center">
          &copy; {new Date().getFullYear()} Maek. All rights reserved.
        </p>
      </section>
    </div>
  )
}

const buttonBase =
  'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors'
const buttonDefault = `${buttonBase} border-[var(--color-border-subtle)] bg-[var(--color-input-bg)] hover:bg-[var(--color-overlay-bg)] text-neutral-ink`
const buttonDisabled = `${buttonBase} border-[var(--color-border-subtle)] bg-[var(--color-input-bg)] text-neutral-ink opacity-50 cursor-not-allowed`
const buttonAccent = `${buttonBase} border-blue-500 bg-blue-500 hover:bg-blue-600 text-white`

function UpdateControls({
  status,
  version,
  error,
  actionPending,
  onCheck,
  onLater,
  onRestart
}: {
  status: string
  version: string | null
  error: string | null
  actionPending: boolean
  onCheck: () => void
  onLater: () => void
  onRestart: () => void
}): ReactElement {
  const isBusy = actionPending || status === 'checking' || status === 'downloading'
  const versionLabel = version ? `v${version}` : 'new version'

  switch (status) {
    case 'available':
      return (
        <>
          <p className="text-xs text-blue-500">Update {versionLabel} is available</p>
          <div className="flex items-center gap-2">
            <button onClick={onCheck} disabled={isBusy} className={buttonDefault}>
              <RefreshCw className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`} />
              Update now
            </button>
            <button onClick={onLater} disabled={actionPending} className={buttonDefault}>
              Later
            </button>
          </div>
        </>
      )

    case 'checking':
      return (
        <>
          <button disabled className={buttonDisabled}>
            <Loader2 className="w-3 h-3 animate-spin" />
            Checking...
          </button>
          <button onClick={onLater} disabled={actionPending} className={buttonDefault}>
            Later
          </button>
        </>
      )

    case 'downloading':
      return (
        <>
          <div className="flex items-center gap-1.5 text-xs text-blue-500">
            <Loader2 className="w-3 h-3 animate-spin" />
            Downloading update {versionLabel}...
          </div>
          <button onClick={onLater} disabled={actionPending} className={buttonDefault}>
            Later
          </button>
        </>
      )

    case 'downloaded':
      return (
        <>
          <p className="text-xs text-green-600 dark:text-green-400">
            Update {versionLabel} is ready
          </p>
          <div className="flex items-center gap-2">
            <button onClick={onRestart} disabled={actionPending} className={buttonAccent}>
              <RotateCcw className="w-3 h-3" />
              Restart to Update
            </button>
            <button onClick={onLater} disabled={actionPending} className={buttonDefault}>
              Later
            </button>
          </div>
        </>
      )

    case 'up-to-date':
      return (
        <>
          <p className="text-xs text-green-600 dark:text-green-400">You are up to date</p>
          <button onClick={onCheck} className={buttonDefault}>
            <RefreshCw className="w-3 h-3" />
            Check for Updates
          </button>
        </>
      )

    case 'error':
      return (
        <>
          <p className="text-xs text-red-500">{error}</p>
          <div className="flex items-center gap-2">
            <button onClick={onCheck} disabled={isBusy} className={buttonDefault}>
              <RefreshCw className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`} />
              Retry
            </button>
            <button onClick={onLater} disabled={actionPending} className={buttonDefault}>
              Later
            </button>
          </div>
        </>
      )

    default:
      return (
        <button onClick={onCheck} className={buttonDefault}>
          <RefreshCw className="w-3 h-3" />
          Check for Updates
        </button>
      )
  }
}
