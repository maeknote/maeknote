import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import DOMPurify from 'dompurify'
import { renderAsync } from 'docx-preview'
import type { PreviewFormatProps } from './types'
import { PreviewLoadingView } from './PreviewLoadingView'
import { PreviewErrorView } from './PreviewErrorView'
import { DocumentViewer } from './DocumentViewer'
import { useAnchoredPreviewZoom } from './useAnchoredPreviewZoom'
import { useTabPreviewScale } from '../../hooks/useTabPreviewScale'
import { stringBytes, useReportRenderBytes } from './previewResources'

const MIN_SCALE = 0.6
const MAX_SCALE = 2.4

/** Prefix for docx-preview's generated classes; styles are scoped under it. */
const DOCX_CLASS = 'maek-docx'

function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value))
}

interface RenderedDocx {
  /** Detached node holding the document's <style> elements and page sections. */
  node: HTMLElement
  bytes: number
}

type DocxPreviewState =
  | { status: 'loading' }
  | { status: 'ready'; rendered: RenderedDocx }
  | { status: 'error'; message: string }

/**
 * Renders a .docx as Word-like pages (page size, margins, headers, footers).
 * Pages break only where the document has explicit page or section breaks.
 */
export function DocxPreviewPane({ tab, source }: PreviewFormatProps) {
  const [state, setState] = useState<DocxPreviewState>({ status: 'loading' })
  const [scale, setScale] = useTabPreviewScale(tab.id)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const hostRef = useRef<HTMLDivElement | null>(null)

  useAnchoredPreviewZoom({
    scrollContainerRef,
    scale,
    setScale,
    clampScale
  })

  useReportRenderBytes(state.status === 'ready' ? state.rendered.bytes : 0)

  useEffect(() => {
    let cancelled = false
    setState({ status: 'loading' })

    // Render off-document so a stale render never writes into the visible pane.
    const node = document.createElement('div')
    const styles = document.createElement('div')
    const body = document.createElement('div')
    node.append(styles, body)

    renderAsync(source.bytes, body, styles, {
      className: DOCX_CLASS,
      inWrapper: true,
      breakPages: true,
      ignoreLastRenderedPageBreak: true,
      // Embedded fonts load from blob URLs the renderer CSP does not allow.
      ignoreFonts: true,
      // Images become data: URIs so the sanitizer below keeps them.
      useBase64URL: true,
      // altChunk embeds raw HTML in an iframe; never render it.
      renderAltChunks: false,
      renderComments: false,
      renderChanges: false
    })
      .then(() => {
        if (cancelled) return
        DOMPurify.sanitize(body, {
          IN_PLACE: true,
          USE_PROFILES: { html: true, svg: true }
        })
        setState({
          status: 'ready',
          rendered: { node, bytes: stringBytes(node.innerHTML) }
        })
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setState({
          status: 'error',
          message: error instanceof Error ? error.message : 'Failed to render document.'
        })
      })

    return () => {
      cancelled = true
    }
  }, [source.bytes])

  const rendered = state.status === 'ready' ? state.rendered : null
  useLayoutEffect(() => {
    const host = hostRef.current
    if (!host || !rendered) return
    host.replaceChildren(rendered.node)
    return () => {
      host.replaceChildren()
    }
  }, [rendered])

  // Links must not navigate the app window: open web links externally and
  // scroll to in-document bookmarks.
  const handleClick = (event: MouseEvent<HTMLDivElement>): void => {
    const anchor = (event.target as Element).closest('a[href]')
    if (!anchor) return
    event.preventDefault()
    const href = anchor.getAttribute('href') ?? ''
    if (href.startsWith('#')) {
      const id = decodeURIComponent(href.slice(1))
      const target = hostRef.current?.querySelector(
        `[id="${CSS.escape(id)}"], [name="${CSS.escape(id)}"]`
      )
      target?.scrollIntoView({ block: 'start' })
      return
    }
    if (/^(https?:|mailto:)/i.test(href)) {
      void window.api.openExternalUrl(href)
    }
  }

  if (state.status === 'error') {
    return <PreviewErrorView message={state.message} />
  }

  if (state.status === 'loading') {
    return <PreviewLoadingView label="Preparing document preview..." />
  }

  return (
    <DocumentViewer
      backgroundClassName="preview-gutter"
      scrollContainerRef={scrollContainerRef}
      tabId={tab.id}
      zoom={{
        scale,
        onZoomOut: () => setScale((value) => clampScale(value - 0.1)),
        onZoomIn: () => setScale((value) => clampScale(value + 0.1))
      }}
    >
      <div
        ref={hostRef}
        className="docx-preview-host"
        style={{ zoom: scale }}
        onClick={handleClick}
      />
    </DocumentViewer>
  )
}
