import { useEffect, useRef, useState } from 'react'
import DOMPurify from 'dompurify'
import mammoth from 'mammoth'
import type { PreviewFormatProps } from './types'
import { PreviewLoadingView } from './PreviewLoadingView'
import { PreviewErrorView } from './PreviewErrorView'
import { DocumentViewer } from './DocumentViewer'
import { PreviewSurface } from './PreviewSurface'
import { useAnchoredPreviewZoom } from './useAnchoredPreviewZoom'
import { useTabPreviewScale } from '../../hooks/useTabPreviewScale'
import { stringBytes, useReportRenderBytes } from './previewResources'

const MIN_SCALE = 0.6
const MAX_SCALE = 2.4

function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value))
}

interface DocxPreviewState {
  html: string | null
  warning: string | null
  error: string | null
}

export function DocxPreviewPane({ tab, source }: PreviewFormatProps) {
  const [state, setState] = useState<DocxPreviewState>({
    html: null,
    warning: null,
    error: null
  })
  const [scale, setScale] = useTabPreviewScale(tab.id)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)

  useAnchoredPreviewZoom({
    scrollContainerRef,
    scale,
    setScale,
    clampScale
  })

  useReportRenderBytes(stringBytes(state.html))

  useEffect(() => {
    let cancelled = false

    void mammoth
      .convertToHtml(
        { arrayBuffer: source.bytes },
        {
          externalFileAccess: false
        }
      )
      .then((result) => {
        if (cancelled) return
        setState({
          html: DOMPurify.sanitize(result.value, { USE_PROFILES: { html: true } }),
          warning: result.messages.map((message) => message.message).join(' ') || null,
          error: null
        })
      })
      .catch((error: Error) => {
        if (cancelled) return
        setState({ html: null, warning: null, error: error.message })
      })

    return () => {
      cancelled = true
    }
  }, [source.bytes])

  if (state.error) {
    return <PreviewErrorView message={state.error} />
  }

  if (!state.html) {
    return <PreviewLoadingView label="Preparing document preview..." />
  }

  return (
    <DocumentViewer
      scrollContainerRef={scrollContainerRef}
      tabId={tab.id}
      zoom={{
        scale,
        onZoomOut: () => setScale((value) => clampScale(value - 0.1)),
        onZoomIn: () => setScale((value) => clampScale(value + 0.1))
      }}
    >
      <PreviewSurface className="w-full max-w-4xl" style={{ zoom: scale }}>
        <div className="px-10 py-10">
          {state.warning && (
            <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-700/30 dark:bg-amber-900/20 dark:text-amber-300">
              {state.warning}
            </div>
          )}
          <div
            className={[
              'text-[15px] leading-7 text-neutral-ink',
              '[&_a]:text-maek-red [&_a]:underline',
              '[&_h1]:text-3xl [&_h1]:font-bold [&_h1]:mt-0 [&_h1]:mb-4',
              '[&_h2]:text-2xl [&_h2]:font-semibold [&_h2]:mt-8 [&_h2]:mb-3',
              '[&_h3]:text-xl [&_h3]:font-semibold [&_h3]:mt-6 [&_h3]:mb-2',
              '[&_p]:my-3',
              '[&_ul]:list-disc [&_ul]:pl-6 [&_ul]:my-3',
              '[&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:my-3',
              '[&_table]:w-full [&_table]:border-collapse [&_table]:my-5',
              '[&_td]:border [&_td]:border-border-gray [&_td]:px-3 [&_td]:py-2',
              '[&_th]:border [&_th]:border-border-gray [&_th]:px-3 [&_th]:py-2 [&_th]:bg-surface-overlay-strong',
              '[&_img]:max-w-full [&_img]:h-auto [&_img]:rounded-md'
            ].join(' ')}
            dangerouslySetInnerHTML={{ __html: state.html }}
          />
        </div>
      </PreviewSurface>
    </DocumentViewer>
  )
}
