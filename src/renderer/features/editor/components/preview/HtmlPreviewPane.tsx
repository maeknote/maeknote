import { useEffect, useRef, useState, type ReactElement } from 'react'
import { ArrowLeft, ArrowRight, Code2, ExternalLink, RefreshCw } from 'lucide-react'
import type { PreviewFormatProps } from './types'
import { PreviewErrorView } from './PreviewErrorView'
import { useTabStore } from '../../stores/tabStore'

export function HtmlPreviewPane({ tab, source }: PreviewFormatProps): ReactElement {
  const invalidatePreview = useTabStore((state) => state.invalidatePreview)
  const setPreviewFormat = useTabStore((state) => state.setPreviewFormat)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const [openError, setOpenError] = useState<string | null>(null)
  const [navigationState, setNavigationState] = useState({ canGoBack: false, canGoForward: false })

  useEffect(() => {
    const handleMessage = (event: MessageEvent): void => {
      if (event.source !== iframeRef.current?.contentWindow) return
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
  }, [source.filePath, source.htmlPreviewUrl, tab.id, tab.name, tab.previewNonce])

  if (!source.htmlPreviewUrl) {
    return <PreviewErrorView message="Missing HTML preview URL." />
  }

  const handleReload = (): void => {
    setOpenError(null)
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

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-white">
      <div className="preview-frame-toolbar shrink-0 flex-wrap gap-y-2">
        <div className="flex min-w-0 items-center gap-2">
          <div className="preview-frame-chip max-w-[360px] truncate text-xs">
            {openError ?? 'HTML preview'}
          </div>
        </div>
        <div className="ml-auto flex items-center justify-end gap-2">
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
            onClick={() => void handleOpenInDefaultApp()}
            aria-label="Open HTML in default browser"
            data-tooltip="Open in Browser"
          >
            <ExternalLink className="h-4 w-4" />
          </button>
        </div>
      </div>
      <iframe
        ref={iframeRef}
        key={`${tab.id}:${tab.previewNonce}`}
        title={tab.name}
        src={source.htmlPreviewUrl}
        className="block min-h-0 w-full flex-1 border-0 bg-white"
        sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups-to-escape-sandbox"
        referrerPolicy="no-referrer"
        onError={() => {
          console.error('[HTML Preview] iframe error:', {
            tabId: tab.id,
            filePath: source.filePath,
            htmlPreviewUrl: source.htmlPreviewUrl
          })
        }}
      />
    </div>
  )
}
