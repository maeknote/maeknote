import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Code2,
  ExternalLink,
  Lock,
  LockOpen,
  RefreshCw,
  ShieldQuestion
} from 'lucide-react'
import type { CustomPagePermissionRequest } from '@shared/types'
import { Button } from '@renderer/shared/components'
import type { PreviewFormatProps } from './types'
import { PreviewErrorView } from './PreviewErrorView'
import { useTabStore } from '../../stores/tabStore'
import { openBrowserPage } from '../../stores/browserPageStore'
import { useHtmlPageStore } from '../../stores/htmlPageStore'
import { FileHeaderActions } from '../file-header/FileHeaderSlot'

// Mount release is deferred so a StrictMode effect re-run can keep the mount.
const MOUNT_RELEASE_DELAY_MS = 1000
const pendingReleases = new Map<string, ReturnType<typeof setTimeout>>()

function keepMount(mountId: string): void {
  const timer = pendingReleases.get(mountId)
  if (timer) clearTimeout(timer)
  pendingReleases.delete(mountId)
}

function releaseMountLater(mountId: string): void {
  keepMount(mountId)
  pendingReleases.set(
    mountId,
    setTimeout(() => {
      pendingReleases.delete(mountId)
      void window.api.customPageUnmount(mountId)
    }, MOUNT_RELEASE_DELAY_MS)
  )
}

function describeScope(scope: string): string {
  return scope ? `the “${scope}” folder` : 'this workspace'
}

function describeFiles(request: CustomPagePermissionRequest): string {
  const prefix = request.scope ? `${request.scope}/` : ''
  const names = request.files.map((file) =>
    file.startsWith(prefix) ? file.slice(prefix.length) : file
  )
  if (names.length <= 3) return names.join(', ')
  return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`
}

const BANNER_CLASS =
  'flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--color-border-subtle)] bg-[var(--color-input-bg)] px-[18px] py-2 text-xs text-[var(--color-neutral-ink)]'
const BANNER_BUTTON_CLASS = 'h-7 px-3 text-xs'

// Must match main/preview/customPages/activity.ts.
const ACTIVITY_MESSAGE = 'maek:preview-activity'
const READY_MESSAGE = 'maek:preview-ready'

export function HtmlPreviewPane({
  tab,
  source,
  isActive = true
}: PreviewFormatProps): ReactElement {
  const invalidatePreview = useTabStore((state) => state.invalidatePreview)
  const setPreviewFormat = useTabStore((state) => state.setPreviewFormat)
  const selfSaved = useHtmlPageStore((state) => Boolean(state.selfSavedTabs[tab.id]))
  const clearSelfSaved = useHtmlPageStore((state) => state.clearSelfSaved)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const [openError, setOpenError] = useState<string | null>(null)
  const [navigationState, setNavigationState] = useState({ canGoBack: false, canGoForward: false })
  const htmlPage = source.htmlPage
  const mountId = htmlPage?.mountId ?? null
  const pagePath = htmlPage?.page ?? null
  const [granted, setGranted] = useState(htmlPage?.granted ?? false)
  const [pending, setPending] = useState<CustomPagePermissionRequest | null>(null)

  // H03: tell the page whether it is the shown preview (and the window visible),
  // so its activity prelude can pause recurring intervals while hidden.
  const isActiveRef = useRef(isActive)
  isActiveRef.current = isActive
  const postActivity = useCallback(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { type: ACTIVITY_MESSAGE, active: isActiveRef.current && !document.hidden },
      '*'
    )
  }, [])

  useEffect(() => {
    postActivity()
  }, [isActive, postActivity])

  useEffect(() => {
    document.addEventListener('visibilitychange', postActivity)
    return () => document.removeEventListener('visibilitychange', postActivity)
  }, [postActivity])

  // The mount lives as long as this preview shows it.
  useEffect(() => {
    if (!mountId) return
    keepMount(mountId)
    clearSelfSaved(tab.id)
    return () => releaseMountLater(mountId)
  }, [clearSelfSaved, mountId, tab.id])

  useEffect(() => {
    if (!mountId) return
    let cancelled = false

    const offPermission = window.api.onCustomPagePermission((event) => {
      if (event.mountId !== mountId) return
      if (event.status === 'pending') {
        setPending(event)
      } else {
        setPending((current) => (current?.requestId === event.requestId ? null : current))
      }
    })
    const offGrant = window.api.onCustomPageGrant((event) => {
      if (event.page === pagePath) setGranted(event.granted)
    })

    void window.api.customPageState(mountId).then((result) => {
      if (cancelled || !result.success) return
      setGranted(result.state.granted)
      setPending(result.state.pending)
    })

    return () => {
      cancelled = true
      offPermission()
      offGrant()
    }
  }, [mountId, pagePath])

  useEffect(() => {
    const handleMessage = (event: MessageEvent): void => {
      if (event.source !== iframeRef.current?.contentWindow) return
      if (event.data?.type === READY_MESSAGE) {
        postActivity()
        return
      }
      if (
        event.data?.type === 'maek-html-preview-open-external' &&
        typeof event.data.url === 'string'
      ) {
        void window.api.openExternalUrl(event.data.url)
        return
      }
      if (!event.data || event.data.type !== 'maek-html-preview-nav-state') return
      setNavigationState({
        canGoBack: Boolean(event.data.canGoBack),
        canGoForward: Boolean(event.data.canGoForward)
      })
    }

    window.addEventListener('message', handleMessage)
    return () => {
      window.removeEventListener('message', handleMessage)
    }
  }, [source.filePath, htmlPage?.pageUrl, tab.id, tab.name, tab.previewNonce, postActivity])

  if (!htmlPage) {
    return <PreviewErrorView message="Missing HTML preview URL." />
  }

  const handleReload = (): void => {
    setOpenError(null)
    clearSelfSaved(tab.id)
    invalidatePreview(tab.id)
  }

  const handleNavigate = (direction: 'back' | 'forward'): void => {
    iframeRef.current?.contentWindow?.postMessage({ type: 'maek-html-preview-nav', direction }, '*')
  }

  const handleOpenAsCode = (): void => {
    setOpenError(null)
    setPreviewFormat(tab.id, 'code')
  }

  const handleOpenInDefaultApp = async (): Promise<void> => {
    setOpenError(null)
    const result = await window.api.openFileInDefaultApp(source.filePath)
    if (!result.success) {
      setOpenError(result.error)
    }
  }

  const handleDecide = async (allow: boolean): Promise<void> => {
    if (!pending) return
    setOpenError(null)
    const result = await window.api.customPageDecide(pending.requestId, allow)
    if (!result.success) setOpenError(result.error)
    setPending(null)
  }

  const handleToggleGrant = async (): Promise<void> => {
    setOpenError(null)
    const result = await window.api.customPageSetGrant(htmlPage.mountId, !granted)
    if (!result.success) setOpenError(result.error)
  }

  const canChangeGrant = htmlPage.mode === 'free' && htmlPage.writable
  // Shown only when it says more than "this is an HTML preview".
  const statusLabel =
    openError ??
    (htmlPage.mode === 'manifest'
      ? `${htmlPage.title ?? 'HTML page'} · saves declared files`
      : !htmlPage.writable
        ? 'Outside workspace'
        : granted
          ? 'Saving allowed'
          : null)

  const status: ReactNode = statusLabel ? (
    <div
      className={`preview-frame-chip max-w-[240px] truncate text-xs ${openError ? 'text-[var(--color-destructive)]' : ''}`}
      role={openError ? 'alert' : undefined}
    >
      {statusLabel}
    </div>
  ) : null

  const actions = (
    <>
      <button
        type="button"
        className="preview-frame-icon-button"
        onClick={() => handleNavigate('back')}
        disabled={!navigationState.canGoBack}
        aria-label="Go back"
        data-tooltip="Back"
      >
        <ArrowLeft className="h-4 w-4" />
      </button>
      <button
        type="button"
        className="preview-frame-icon-button"
        onClick={() => handleNavigate('forward')}
        disabled={!navigationState.canGoForward}
        aria-label="Go forward"
        data-tooltip="Forward"
      >
        <ArrowRight className="h-4 w-4" />
      </button>
      <button
        type="button"
        className="preview-frame-icon-button"
        onClick={handleReload}
        aria-label="Reload HTML preview"
        data-tooltip="Reload"
      >
        <RefreshCw className="h-4 w-4" />
      </button>
      {canChangeGrant && (
        <button
          type="button"
          className="preview-frame-icon-button"
          onClick={() => void handleToggleGrant()}
          aria-label={
            granted ? 'Stop this page from saving files' : 'Allow this page to save files'
          }
          aria-pressed={granted}
          data-tooltip={granted ? 'Saving allowed · click to lock' : 'Allow saving'}
        >
          {granted ? <LockOpen className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
        </button>
      )}
      <button
        type="button"
        className="preview-frame-icon-button"
        onClick={handleOpenAsCode}
        aria-label="Open HTML as code"
        data-tooltip="Open as Code"
      >
        <Code2 className="h-4 w-4" />
      </button>
      <button
        type="button"
        className="preview-frame-icon-button"
        aria-label="Run HTML in browser with page API"
        data-tooltip="Run in Browser (Page API)"
        onClick={() => {
          void openBrowserPage(source.filePath).then((error) => setOpenError(error))
        }}
      >
        <ExternalLink className="h-4 w-4" />
      </button>
      <button
        type="button"
        className="preview-frame-icon-button"
        onClick={() => void handleOpenInDefaultApp()}
        aria-label="Open HTML in default browser"
        data-tooltip="Open in Browser"
      >
        <ExternalLink className="h-4 w-4" />
      </button>
    </>
  )

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-white">
      <FileHeaderActions
        fallback={(children) => (
          <div className="preview-frame-toolbar shrink-0 flex-wrap gap-y-2">{children}</div>
        )}
      >
        {status}
        {actions}
      </FileHeaderActions>
      {pending && (
        <div className={BANNER_CLASS} role="alertdialog" aria-label="Page wants to save files">
          <ShieldQuestion className="h-4 w-4 shrink-0 text-[var(--color-muted-text)]" />
          <span className="min-w-0 flex-1">
            This page wants to save files in {describeScope(pending.scope)}:{' '}
            <span className="font-medium">{describeFiles(pending)}</span>. Allow it to edit text
            files in this folder from now on?
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              className={BANNER_BUTTON_CLASS}
              onClick={() => void handleDecide(false)}
            >
              Deny
            </Button>
            <Button className={BANNER_BUTTON_CLASS} onClick={() => void handleDecide(true)}>
              Allow
            </Button>
          </div>
        </div>
      )}
      {selfSaved && (
        <div className={BANNER_CLASS} role="status">
          <span className="min-w-0 flex-1">
            This page saved a new version of itself. Reload to see it.
          </span>
          <Button variant="outline" className={BANNER_BUTTON_CLASS} onClick={handleReload}>
            Reload
          </Button>
        </div>
      )}
      <iframe
        ref={iframeRef}
        key={`${tab.id}:${tab.previewNonce}`}
        title={tab.name}
        src={htmlPage.pageUrl}
        onLoad={postActivity}
        className="block min-h-0 w-full flex-1 border-0 bg-white"
        sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-modals allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer"
        onError={() => {
          console.error('[HTML Preview] iframe error:', {
            tabId: tab.id,
            filePath: source.filePath,
            pageUrl: htmlPage.pageUrl
          })
        }}
      />
    </div>
  )
}
