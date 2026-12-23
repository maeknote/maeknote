import type { ReactElement } from 'react'
import { useState, useEffect } from 'react'
import { Code, Mail, Globe, MessageCircle, RefreshCw, Loader2, RotateCcw } from 'lucide-react'
import {
  useUpdaterStore,
  useUpdateStatus,
  useUpdateVersion,
  useUpdateError
} from '@renderer/features/updater'
import { BRAND } from '@shared/brand'

const LINKS = [
  {
    icon: Globe,
    label: 'Website',
    description: new URL(BRAND.website).hostname,
    href: BRAND.website
  },
  {
    icon: Code,
    label: 'Source code',
    description: BRAND.repository.replace('https://', ''),
    href: BRAND.repository
  },
  {
    icon: Mail,
    label: 'Contact',
    description: BRAND.supportEmail,
    href: `mailto:${BRAND.supportEmail}`
  },
  {
    icon: MessageCircle,
    label: 'Feedback',
    description: 'Share your thoughts',
    href: `mailto:${BRAND.supportEmail}`
  },
  {
    icon: XLogo,
    label: 'Talk to the developer',
    description: 'Ideas, requests, or just say hi',
    href: BRAND.developerProfile
  }
]

// lucide-react has no X brand icon, so draw the logo inline.
function XLogo({ className }: { className?: string }): ReactElement {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  )
}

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
        <h3 className="text-lg font-semibold text-neutral-ink">{BRAND.name}</h3>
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
      <section className="space-y-1 text-center text-xs text-muted-text">
        <p>
          &copy; {new Date().getFullYear()} {BRAND.publisher}. Free software under the GNU AGPL,
          version 3 or later, with no warranty.
        </p>
        <p className="space-x-3">
          <button className={legalLink} onClick={() => void window.api.openLegalFile('license')}>
            License
          </button>
          <button className={legalLink} onClick={() => void window.api.openLegalFile('notices')}>
            Third-party notices
          </button>
        </p>
      </section>
    </div>
  )
}

const legalLink = 'underline underline-offset-2 hover:text-neutral-ink transition-colors'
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

    case 'disabled':
      return <p className="text-xs text-muted-text">This build does not update itself</p>

    default:
      return (
        <button onClick={onCheck} className={buttonDefault}>
          <RefreshCw className="w-3 h-3" />
          Check for Updates
        </button>
      )
  }
}
