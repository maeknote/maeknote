import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement
} from 'react'
import {
  GlobalWorkerOptions,
  TextLayer,
  getDocument,
  type PDFDocumentProxy,
  type PDFPageProxy,
  type RenderTask
} from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PreviewFormatProps } from './types'
import { PreviewErrorView } from './PreviewErrorView'
import { PreviewSurface } from './PreviewSurface'
import {
  BundledCMapReaderFactory,
  BundledStandardFontDataFactory,
  BundledWasmFactory
} from './pdfAssetFactories'
import { useAnchoredPreviewZoom } from './useAnchoredPreviewZoom'
import { usePagedPreviewNavigation } from './usePagedPreviewNavigation'
import { DocumentViewer } from './DocumentViewer'
import { useTabPreviewScale } from '../../hooks/useTabPreviewScale'
import { RenderQueue } from './pdfRenderQueue'
import { useReportRenderBytes } from './previewResources'

GlobalWorkerOptions.workerSrc = pdfWorkerUrl

const MIN_SCALE = 0.6
const MAX_SCALE = 2.4
/** Pages rendered at once per document. */
const MAX_CONCURRENT_RENDERS = 2
/** Pages kept rendered before and after the visible ones. */
const OVERSCAN_PAGES = 1
/** Same limit as the PDF.js viewer: larger pages render at a lower pixel ratio. */
const MAX_CANVAS_PIXELS = 2 ** 25
/** Page sizes are read in batches after the first page is shown. */
const SIZE_BATCH = 24

function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value))
}

type PageSize = readonly [width: number, height: number]

function isCancellation(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name
  return name === 'RenderingCancelledException' || name === 'AbortError'
}

interface PageCanvasProps {
  document: PDFDocumentProxy
  pageNumber: number
  scale: number
  queue: RenderQueue
  onRenderError: (message: string) => void
}

/**
 * Canvas and text layer for one page. Mounted only while the page is near the
 * viewport; unmounting cancels its work and releases the canvas backing store.
 */
function PageCanvas({
  document,
  pageNumber,
  scale,
  queue,
  onRenderError
}: PageCanvasProps): ReactElement {
  const canvasElementRef = useRef<HTMLCanvasElement | null>(null)
  const textLayerElementRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const canvasRef = canvasElementRef.current
    const textLayerRef = textLayerElementRef.current
    if (!canvasRef || !textLayerRef) return

    const controller = new AbortController()
    const { signal } = controller
    let release: (() => void) | null = null
    let page: PDFPageProxy | null = null
    let renderTask: RenderTask | null = null
    let textLayer: TextLayer | null = null

    const run = async (): Promise<void> => {
      release = await queue.acquire(signal)
      if (signal.aborted) return
      page = await document.getPage(pageNumber)
      if (signal.aborted) return

      const viewport = page.getViewport({ scale })
      const pixelRatio = Math.min(
        window.devicePixelRatio || 1,
        Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, viewport.width * viewport.height))
      )
      const transform = pixelRatio === 1 ? undefined : [pixelRatio, 0, 0, pixelRatio, 0, 0]

      canvasRef.width = Math.floor(viewport.width * pixelRatio)
      canvasRef.height = Math.floor(viewport.height * pixelRatio)

      textLayerRef.replaceChildren()
      textLayerRef.style.setProperty('--total-scale-factor', String(viewport.scale))
      renderTask = page.render({ canvas: canvasRef, viewport, transform })
      const textContent = await page.getTextContent()
      if (signal.aborted) return

      textLayer = new TextLayer({
        textContentSource: textContent,
        container: textLayerRef,
        viewport
      })
      await Promise.all([renderTask.promise, textLayer.render()])
    }

    run()
      .catch((error: unknown) => {
        if (signal.aborted || isCancellation(error)) return
        const message = error instanceof Error ? error.message : 'Failed to render PDF page'
        console.error('[PdfPreviewPane] render error:', error)
        onRenderError(message)
      })
      .finally(() => {
        // The slot frees only once PDF.js has really stopped, which keeps the
        // concurrency limit true. Cleanup is deferred by PDF.js while another
        // render of the same page is still running.
        release?.()
        page?.cleanup()
      })

    return () => {
      controller.abort()
      renderTask?.cancel()
      textLayer?.cancel()
      // Release the backing store now; the element may linger until React
      // removes it, and a zero-size canvas holds no pixel memory.
      canvasRef.width = 0
      canvasRef.height = 0
      textLayerRef.replaceChildren()
    }
  }, [document, onRenderError, pageNumber, queue, scale])

  return (
    <>
      <canvas ref={canvasElementRef} className="absolute inset-0 block h-full w-full" />
      <div ref={textLayerElementRef} className="maek-pdf-text-layer select-text" />
    </>
  )
}

interface ScrollAnchor {
  index: number
  offset: number
}

export function PdfPreviewPane({ tab, source, isActive = true }: PreviewFormatProps): ReactElement {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [renderError, setRenderError] = useState<string | null>(null)
  const [scale, setScale] = useTabPreviewScale(tab.id)
  // Unscaled page sizes. Pages not read yet use the first page's size.
  const [pageSizes, setPageSizes] = useState<PageSize[]>([])
  // Rendered page range [first, last], or null when nothing is near the viewport.
  const [range, setRange] = useState<readonly [number, number] | null>(null)

  // PDF.js transfers the buffer it is given to the worker, which detaches it.
  // The copy keeps the cached source intact; it is detached once loading starts.
  const bytes = useMemo(() => source.bytes.slice(0), [source.bytes])
  // Read before PDF.js transfers (detaches) the copy.
  const workingCopyBytes = useMemo(() => bytes.byteLength, [bytes])
  const [queue] = useState(() => new RenderQueue(MAX_CONCURRENT_RENDERS))
  const pageCount = document?.numPages ?? 0

  const {
    itemInput,
    scrollContainerRef,
    navigationTargetRef,
    setItemRef,
    setItemInput,
    startEditingItemInput,
    commitItemInput,
    handleItemInputKeyDown
  } = usePagedPreviewNavigation({
    itemCount: pageCount,
    layoutVersion: scale,
    resetKey: bytes
  })

  useAnchoredPreviewZoom({ scrollContainerRef, scale, setScale, clampScale })

  useEffect(() => {
    let cancelled = false
    setDocument(null)
    setPageSizes([])
    setRange(null)
    const task = getDocument({
      data: new Uint8Array(bytes),
      CMapReaderFactory: BundledCMapReaderFactory,
      StandardFontDataFactory: BundledStandardFontDataFactory,
      WasmFactory: BundledWasmFactory,
      useWorkerFetch: false
    })

    void task.promise
      .then(async (nextDocument) => {
        const first = (await nextDocument.getPage(1)).getViewport({ scale: 1 })
        if (cancelled) return
        setPageSizes(
          Array.from({ length: nextDocument.numPages }, () => [first.width, first.height])
        )
        setDocument(nextDocument)
        setError(null)
        setRenderError(null)
      })
      .catch((nextError: Error) => {
        if (!cancelled) {
          setDocument(null)
          setError(nextError.message)
        }
      })

    return () => {
      cancelled = true
      // Destroys the document, its pages, and the worker port.
      void task.destroy()
    }
  }, [bytes])

  // --- Page placeholders and visibility ------------------------------------

  const pageElements = useRef<(HTMLDivElement | null)[]>([])
  const visiblePages = useRef(new Set<number>())
  const observerRef = useRef<IntersectionObserver | null>(null)

  const updateRange = useCallback((): void => {
    if (visiblePages.current.size === 0) {
      setRange((current) => (current === null ? current : null))
      return
    }
    const visible = [...visiblePages.current]
    const first = Math.max(0, Math.min(...visible) - OVERSCAN_PAGES)
    const last = Math.min(pageCount - 1, Math.max(...visible) + OVERSCAN_PAGES)
    setRange((current) =>
      current && current[0] === first && current[1] === last ? current : [first, last]
    )
  }, [pageCount])

  useEffect(() => {
    const root = scrollContainerRef.current
    if (!document || !root) return
    visiblePages.current.clear()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = Number((entry.target as HTMLElement).dataset.pdfPage) - 1
          if (entry.isIntersecting) visiblePages.current.add(index)
          else visiblePages.current.delete(index)
        }
        updateRange()
      },
      { root }
    )
    observerRef.current = observer
    pageElements.current.forEach((element) => element && observer.observe(element))
    return () => {
      observer.disconnect()
      observerRef.current = null
    }
  }, [document, scrollContainerRef, updateRange])

  // One stable ref callback per page, so re-renders do not unobserve and
  // re-observe every placeholder.
  const pageRefCallbacks = useRef(new Map<number, (element: HTMLDivElement | null) => void>())
  useEffect(() => {
    pageRefCallbacks.current.clear()
  }, [setItemRef])
  const pageRef = (index: number): ((element: HTMLDivElement | null) => void) => {
    let callback = pageRefCallbacks.current.get(index)
    if (!callback) {
      callback = (element) => {
        const previous = pageElements.current[index]
        if (previous === element) return
        if (previous) observerRef.current?.unobserve(previous)
        pageElements.current[index] = element
        if (element) observerRef.current?.observe(element)
        setItemRef(index, element)
      }
      pageRefCallbacks.current.set(index, callback)
    }
    return callback
  }

  // --- Exact page sizes, read in the background ---------------------------

  const anchorRef = useRef<ScrollAnchor | null>(null)
  const pageSizesRef = useRef(pageSizes)
  pageSizesRef.current = pageSizes

  const captureAnchor = useCallback((): void => {
    const container = scrollContainerRef.current
    if (!container) return
    const top = container.getBoundingClientRect().top
    const index = pageElements.current.findIndex(
      (element) => element !== null && element.getBoundingClientRect().bottom > top
    )
    if (index === -1) return
    anchorRef.current = {
      index,
      offset: pageElements.current[index]!.getBoundingClientRect().top - top
    }
  }, [scrollContainerRef])

  useEffect(() => {
    if (!document) return
    let cancelled = false
    const readSizes = async (): Promise<void> => {
      for (let start = 2; start <= document.numPages && !cancelled; start += SIZE_BATCH) {
        const end = Math.min(document.numPages, start + SIZE_BATCH - 1)
        const sizes = await Promise.all(
          Array.from({ length: end - start + 1 }, async (_, offset) => {
            const viewport = (await document.getPage(start + offset)).getViewport({ scale: 1 })
            return [viewport.width, viewport.height] as const
          })
        )
        if (cancelled) return
        const current = pageSizesRef.current
        const changed = sizes.some((size, offset) => {
          const existing = current[start - 1 + offset]
          return !existing || existing[0] !== size[0] || existing[1] !== size[1]
        })
        if (!changed) continue
        captureAnchor()
        const next = current.slice()
        sizes.forEach((size, offset) => (next[start - 1 + offset] = size))
        pageSizesRef.current = next
        setPageSizes(next)
      }
    }
    readSizes().catch((nextError: unknown) => {
      if (!cancelled) console.error('[PdfPreviewPane] page size read failed:', nextError)
    })
    return () => {
      cancelled = true
    }
  }, [captureAnchor, document])

  // Keep the page that was at the top of the viewport in place when sizes of
  // pages above it are corrected.
  useLayoutEffect(() => {
    const anchor = anchorRef.current
    anchorRef.current = null
    // During a page-number jump the target page is the anchor: corrected sizes
    // above it would otherwise stop the smooth scroll short of the target.
    const target = navigationTargetRef.current
    if (anchor && target !== null) {
      pageElements.current[target]?.scrollIntoView({ block: 'start' })
      return
    }
    const container = scrollContainerRef.current
    const element = anchor ? pageElements.current[anchor.index] : null
    if (!anchor || !container || !element) return
    const offset = element.getBoundingClientRect().top - container.getBoundingClientRect().top
    const delta = offset - anchor.offset
    if (delta !== 0) container.scrollTop += delta
  }, [navigationTargetRef, pageSizes, scrollContainerRef])

  // Hidden panes keep placeholders (scroll position, zoom) but no canvases.
  const renderRange = document && isActive ? range : null

  // Worker copy of the file plus canvas pixels × 4 for the rendered pages.
  const pixelRatio = window.devicePixelRatio || 1
  let canvasBytes = 0
  if (renderRange)
    for (let index = renderRange[0]; index <= renderRange[1]; index += 1) {
      const size = pageSizes[index]
      if (!size) continue
      const pixels = size[0] * size[1] * scale * scale * pixelRatio * pixelRatio
      canvasBytes += Math.min(pixels, MAX_CANVAS_PIXELS) * 4
    }
  useReportRenderBytes(workingCopyBytes + canvasBytes)

  if (error) {
    return <PreviewErrorView message={error} />
  }

  if (renderError) {
    return <PreviewErrorView message={renderError} />
  }

  if (!document) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="text-sm text-muted-text">Preparing PDF preview...</div>
      </div>
    )
  }

  return (
    <DocumentViewer
      scrollContainerRef={scrollContainerRef}
      tabId={tab.id}
      itemNavigation={{
        totalItems: pageCount,
        itemInput,
        inputAriaLabel: 'Current page',
        onItemInputChange: setItemInput,
        onItemInputFocus: startEditingItemInput,
        onItemInputBlur: commitItemInput,
        onItemInputKeyDown: handleItemInputKeyDown
      }}
      zoom={{
        scale,
        onZoomOut: () => setScale((value) => clampScale(value - 0.1)),
        onZoomIn: () => setScale((value) => clampScale(value + 0.1))
      }}
    >
      {pageSizes.map(([width, height], index) => {
        const rendered = renderRange !== null && index >= renderRange[0] && index <= renderRange[1]
        return (
          <div key={index} ref={pageRef(index)} data-pdf-page={index + 1}>
            <PreviewSurface>
              <div className="relative" style={{ width: width * scale, height: height * scale }}>
                {rendered && (
                  <PageCanvas
                    // A new canvas per scale: a cancelled render can never paint
                    // over the current one.
                    key={scale}
                    document={document}
                    pageNumber={index + 1}
                    scale={scale}
                    queue={queue}
                    onRenderError={setRenderError}
                  />
                )}
              </div>
            </PreviewSurface>
          </div>
        )
      })}
    </DocumentViewer>
  )
}
