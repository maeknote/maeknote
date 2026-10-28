import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement
} from 'react'
import { Search, MoveHorizontal, Maximize2, RotateCw, ListTree } from 'lucide-react'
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
import { RenderGeneration } from './pdfRenderGeneration'
import { usePdfSearch, PDF_TEXT_CONTENT_PARAMS } from './usePdfSearch'
import type { HighlightSegment } from './pdfSearchModel'
import { bindTextLayerSelection } from './pdfTextLayerSelection'
import { useTabStore } from '../../stores/tabStore'
import { FindBar } from '../find-bar/FindBar'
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

interface PdfOutlineNode {
  title: string
  dest: unknown
  items: PdfOutlineNode[]
}

function isCancellation(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name
  return name === 'RenderingCancelledException' || name === 'AbortError'
}

interface PageCanvasProps {
  document: PDFDocumentProxy
  pageNumber: number
  scale: number
  rotation: number
  queue: RenderQueue
  onRenderError: (message: string) => void
  /** Search match segments to highlight on this page. */
  highlights: HighlightSegment[]
  /** Called with the current match's highlight element once it is drawn. */
  onActiveHighlight: (element: HTMLElement) => void
  /** Navigate to an internal link destination (explicit dest array or named). */
  onNavigateToDest: (dest: unknown) => void
}

const EMPTY_HIGHLIGHTS: HighlightSegment[] = []

/**
 * Draw search highlights inside the text layer spans, like the PDF.js viewer's
 * TextHighlighter: only the matched characters are wrapped, so a match shows
 * as the word itself rather than the whole line. Spans touched last time are
 * restored to plain text first. Returns the touched item indexes and the first
 * element of the current match.
 */
function applyHighlights(
  textDivs: readonly HTMLElement[],
  textStrings: readonly string[],
  segments: readonly HighlightSegment[],
  previouslyTouched: ReadonlySet<number>
): { touched: Set<number>; active: HTMLElement | null } {
  for (const index of previouslyTouched) {
    const div = textDivs[index]
    if (div) div.textContent = textStrings[index] ?? ''
  }

  const byItem = new Map<number, HighlightSegment[]>()
  for (const segment of segments) {
    if (!textDivs[segment.itemIndex]) continue
    const list = byItem.get(segment.itemIndex) ?? []
    list.push(segment)
    byItem.set(segment.itemIndex, list)
  }

  let active: HTMLElement | null = null
  for (const [index, itemSegments] of byItem) {
    const div = textDivs[index]
    const text = textStrings[index] ?? ''
    const fragment = window.document.createDocumentFragment()
    let cursor = 0
    for (const segment of itemSegments) {
      if (segment.from > cursor) fragment.append(text.slice(cursor, segment.from))
      const mark = window.document.createElement('span')
      mark.className = segment.active
        ? 'maek-pdf-highlight maek-pdf-highlight-active'
        : 'maek-pdf-highlight'
      mark.textContent = text.slice(segment.from, segment.to)
      fragment.append(mark)
      if (segment.active && !active) active = mark
      cursor = segment.to
    }
    if (cursor < text.length) fragment.append(text.slice(cursor))
    div.replaceChildren(fragment)
  }
  return { touched: new Set(byItem.keys()), active }
}

/**
 * Canvas and text layer for one page. Mounted only while the page is near the
 * viewport; unmounting cancels its work and releases the canvas backing store.
 *
 * The canvas element is kept stable across scale changes: the parent box is
 * resized to the new scale immediately, so the browser stretches the last good
 * bitmap to fill it (never blank) while a crisp re-render runs. A render
 * generation guard makes a stale (cancelled, lower-scale) render unable to
 * paint over or clear a newer one.
 */
function PageCanvas({
  document,
  pageNumber,
  scale,
  rotation,
  queue,
  onRenderError,
  highlights,
  onActiveHighlight,
  onNavigateToDest
}: PageCanvasProps): ReactElement {
  const canvasElementRef = useRef<HTMLCanvasElement | null>(null)
  const textLayerElementRef = useRef<HTMLDivElement | null>(null)
  const linkLayerElementRef = useRef<HTMLDivElement | null>(null)
  const generationRef = useRef(new RenderGeneration())
  const onNavigateToDestRef = useRef(onNavigateToDest)
  onNavigateToDestRef.current = onNavigateToDest
  // Latest highlights, read by the render without making it re-run.
  const highlightsRef = useRef(highlights)
  highlightsRef.current = highlights
  const onActiveHighlightRef = useRef(onActiveHighlight)
  onActiveHighlightRef.current = onActiveHighlight
  // Spans and strings of the text layer currently in the DOM.
  const textItemsRef = useRef<{ divs: HTMLElement[]; strings: string[] }>({
    divs: [],
    strings: []
  })
  const touchedRef = useRef<Set<number>>(new Set())
  const endOfContentRef = useRef<HTMLElement | null>(null)

  const drawHighlights = useCallback((): void => {
    const { divs, strings } = textItemsRef.current
    const result = applyHighlights(divs, strings, highlightsRef.current, touchedRef.current)
    touchedRef.current = result.touched
    if (result.active) onActiveHighlightRef.current(result.active)
  }, [])

  // Selection support (endOfContent + selecting state) for this page's layer.
  useEffect(() => {
    const layer = textLayerElementRef.current
    if (!layer) return
    const { end, unbind } = bindTextLayerSelection(layer)
    endOfContentRef.current = end
    layer.append(end)
    return () => {
      unbind()
      endOfContentRef.current = null
    }
  }, [])

  useEffect(() => {
    const canvasRef = canvasElementRef.current
    const textLayerRef = textLayerElementRef.current
    if (!canvasRef || !textLayerRef) return

    // A new attempt for this document/page/scale. Any in-flight render from a
    // previous scale becomes stale and must not touch this canvas.
    const generation = generationRef.current.next()
    const controller = new AbortController()
    const { signal } = controller
    let release: (() => void) | null = null
    let page: PDFPageProxy | null = null
    let renderTask: RenderTask | null = null
    let textLayer: TextLayer | null = null
    // Off-screen target so the visible canvas keeps showing the previous bitmap
    // until the new one is fully painted, then we swap in one step.
    const offscreen = window.document.createElement('canvas')

    const run = async (): Promise<void> => {
      release = await queue.acquire(signal)
      if (signal.aborted || !generationRef.current.isCurrent(generation)) return
      page = await document.getPage(pageNumber)
      if (signal.aborted || !generationRef.current.isCurrent(generation)) return

      const viewport = page.getViewport({ scale, rotation })
      const pixelRatio = Math.min(
        window.devicePixelRatio || 1,
        Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, viewport.width * viewport.height))
      )
      const transform = pixelRatio === 1 ? undefined : [pixelRatio, 0, 0, pixelRatio, 0, 0]

      offscreen.width = Math.floor(viewport.width * pixelRatio)
      offscreen.height = Math.floor(viewport.height * pixelRatio)

      renderTask = page.render({ canvas: offscreen, viewport, transform })
      const textContent = await page.getTextContent(PDF_TEXT_CONTENT_PARAMS)
      if (signal.aborted || !generationRef.current.isCurrent(generation)) return

      const nextTextLayer = window.document.createElement('div')
      nextTextLayer.className = 'maek-pdf-text-layer select-text'
      nextTextLayer.style.setProperty('--total-scale-factor', String(viewport.scale))
      textLayer = new TextLayer({
        textContentSource: textContent,
        container: nextTextLayer,
        viewport
      })
      await Promise.all([renderTask.promise, textLayer.render()])
      if (signal.aborted || !generationRef.current.isCurrent(generation)) return

      // Swap the freshly rendered bitmap and text into the live DOM in one go.
      canvasRef.width = offscreen.width
      canvasRef.height = offscreen.height
      canvasRef.getContext('2d')?.drawImage(offscreen, 0, 0)
      const end = endOfContentRef.current
      textLayerRef.replaceChildren(...Array.from(nextTextLayer.childNodes), ...(end ? [end] : []))
      textLayerRef.style.setProperty('--total-scale-factor', String(viewport.scale))
      const minFontSize = nextTextLayer.style.getPropertyValue('--min-font-size')
      if (minFontSize) textLayerRef.style.setProperty('--min-font-size', minFontSize)
      textItemsRef.current = { divs: textLayer.textDivs, strings: textLayer.textContentItemsStr }
      touchedRef.current = new Set()
      drawHighlights()

      // Link overlay: external links open externally, internal links navigate.
      const linkLayerRef = linkLayerElementRef.current
      if (linkLayerRef) {
        const annotations = await page.getAnnotations({ intent: 'display' })
        if (signal.aborted || !generationRef.current.isCurrent(generation)) return
        const links = window.document.createElement('div')
        for (const annotation of annotations) {
          const a = annotation as {
            subtype?: string
            rect?: number[]
            url?: string
            dest?: unknown
          }
          if (a.subtype !== 'Link' || !a.rect) continue
          const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(a.rect)
          const left = Math.min(x1, x2)
          const top = Math.min(y1, y2)
          const el = window.document.createElement('a')
          el.className = 'maek-pdf-link'
          el.style.left = `${left}px`
          el.style.top = `${top}px`
          el.style.width = `${Math.abs(x2 - x1)}px`
          el.style.height = `${Math.abs(y2 - y1)}px`
          if (a.url) {
            el.href = a.url
            el.addEventListener('click', (event) => {
              event.preventDefault()
              void window.api.openExternalUrl(a.url as string)
            })
          } else if (a.dest != null) {
            el.href = '#'
            el.addEventListener('click', (event) => {
              event.preventDefault()
              onNavigateToDestRef.current(a.dest)
            })
          }
          links.appendChild(el)
        }
        linkLayerRef.replaceChildren(...Array.from(links.childNodes))
      }
    }

    run()
      .catch((error: unknown) => {
        if (signal.aborted || isCancellation(error)) return
        if (!generationRef.current.isCurrent(generation)) return
        const message = error instanceof Error ? error.message : 'Failed to render PDF page'
        console.error('[PdfPreviewPane] render error:', error)
        onRenderError(message)
      })
      .finally(() => {
        // The slot frees only once PDF.js has really stopped, which keeps the
        // concurrency limit true.
        release?.()
        page?.cleanup()
        offscreen.width = 0
        offscreen.height = 0
      })

    return () => {
      controller.abort()
      renderTask?.cancel()
      textLayer?.cancel()
    }
  }, [document, onRenderError, pageNumber, queue, scale, rotation, drawHighlights])

  // Redraw highlights when matches or the current match change, without
  // re-rendering the page.
  useEffect(() => {
    drawHighlights()
  }, [highlights, drawHighlights])

  // Release the backing store only when the page truly unmounts (scrolled far
  // out of range), not on every zoom — zeroing on zoom is what blanked the page.
  useEffect(() => {
    const canvasRef = canvasElementRef.current
    const textLayerRef = textLayerElementRef.current
    const linkLayerRef = linkLayerElementRef.current
    return () => {
      if (canvasRef) {
        canvasRef.width = 0
        canvasRef.height = 0
      }
      textLayerRef?.replaceChildren()
      textItemsRef.current = { divs: [], strings: [] }
      linkLayerRef?.replaceChildren()
    }
  }, [])

  return (
    <>
      <canvas ref={canvasElementRef} className="absolute inset-0 block h-full w-full" />
      <div ref={textLayerElementRef} className="maek-pdf-text-layer select-text" />
      <div ref={linkLayerElementRef} className="maek-pdf-link-layer" />
    </>
  )
}

interface ScrollAnchor {
  index: number
  offset: number
}

/** Recursive table-of-contents list. Clicking a node navigates to its dest. */
function OutlineTree({
  nodes,
  onNavigate,
  depth
}: {
  nodes: PdfOutlineNode[]
  onNavigate: (dest: unknown) => void
  depth: number
}): ReactElement {
  return (
    <ul className="py-1">
      {nodes.map((node, index) => (
        <li key={`${depth}-${index}`}>
          <button
            type="button"
            onClick={() => node.dest != null && onNavigate(node.dest)}
            style={{ paddingLeft: `${12 + depth * 12}px` }}
            className="block w-full truncate py-1 pr-2 text-left text-xs text-neutral-ink hover:bg-surface-overlay"
            title={node.title}
          >
            {node.title}
          </button>
          {node.items.length > 0 && (
            <OutlineTree nodes={node.items} onNavigate={onNavigate} depth={depth + 1} />
          )}
        </li>
      ))}
    </ul>
  )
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
  // View rotation in degrees (0/90/180/270).
  const [rotation, setRotation] = useState(0)
  // Find bar visibility.
  const [findOpen, setFindOpen] = useState(false)
  const findInputRef = useRef<HTMLInputElement | null>(null)
  // Outline (table of contents) panel.
  const [panelOpen, setPanelOpen] = useState(false)
  const [outline, setOutline] = useState<PdfOutlineNode[]>([])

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

  const search = usePdfSearch(document)
  const activeMatchPage = search.activeMatch?.pageIndex ?? null
  // Set when the current match changes; the page holding it scrolls the
  // match's highlight into view once drawn, then clears it.
  const pendingMatchScrollRef = useRef(false)
  const isActiveRef = useRef(isActive)
  isActiveRef.current = isActive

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

  // When the current match changes, bring its page into view so it renders;
  // the page then scrolls to the highlight itself (handleActiveHighlight).
  // A layout effect so the flag is set before pages draw highlights.
  useLayoutEffect(() => {
    if (activeMatchPage === null) {
      pendingMatchScrollRef.current = false
      return
    }
    pendingMatchScrollRef.current = true
    const element = pageElements.current[activeMatchPage]
    const container = scrollContainerRef.current
    if (!element || !container) return
    const pageRect = element.getBoundingClientRect()
    const viewRect = container.getBoundingClientRect()
    if (pageRect.bottom < viewRect.top || pageRect.top > viewRect.bottom) {
      element.scrollIntoView({ block: 'center' })
    }
  }, [activeMatchPage, search.activeMatch, scrollContainerRef])

  const handleActiveHighlight = useCallback((element: HTMLElement): void => {
    if (!pendingMatchScrollRef.current) return
    pendingMatchScrollRef.current = false
    element.scrollIntoView({ block: 'center', inline: 'nearest' })
  }, [])

  // Fit modes compute a scale from the first page size and the viewport.
  const applyFit = useCallback(
    (mode: 'width' | 'page' | 'actual'): void => {
      const container = scrollContainerRef.current
      const first = pageSizesRef.current[0]
      if (!container || !first) return
      const rotated = rotation % 180 !== 0
      const pageW = rotated ? first[1] : first[0]
      const pageH = rotated ? first[0] : first[1]
      // Account for the page padding (px-5 py-5 = 20px each side) in the viewport.
      const availW = container.clientWidth - 40
      const availH = container.clientHeight - 40
      if (mode === 'actual') {
        setScale(clampScale(1))
        return
      }
      if (mode === 'width') {
        setScale(clampScale(availW / pageW))
        return
      }
      setScale(clampScale(Math.min(availW / pageW, availH / pageH)))
    },
    [rotation, scrollContainerRef, setScale]
  )

  // Load the document outline (table of contents) once per document.
  useEffect(() => {
    if (!document) {
      setOutline([])
      return
    }
    let cancelled = false
    void document
      .getOutline()
      .then((raw) => {
        if (cancelled) return
        const map = (nodes: typeof raw): PdfOutlineNode[] =>
          (nodes ?? []).map((node) => ({
            title: node.title,
            dest: node.dest,
            items: map(node.items as typeof raw)
          }))
        setOutline(map(raw))
      })
      .catch(() => {
        if (!cancelled) setOutline([])
      })
    return () => {
      cancelled = true
    }
  }, [document])

  const rotate = useCallback((): void => {
    setRotation((value) => (value + 90) % 360)
  }, [])

  // Resolve an internal link destination to a page and scroll to it.
  const navigateToDest = useCallback(
    (dest: unknown): void => {
      if (!document) return
      void (async () => {
        try {
          const explicit = Array.isArray(dest) ? dest : await document.getDestination(String(dest))
          const ref = Array.isArray(explicit) ? explicit[0] : null
          if (!ref) return
          const pageIndex = await document.getPageIndex(
            ref as Parameters<typeof document.getPageIndex>[0]
          )
          pageElements.current[pageIndex]?.scrollIntoView({ block: 'start', behavior: 'smooth' })
        } catch (error) {
          console.error('[PdfPreviewPane] link navigation failed:', error)
        }
      })()
    },
    [document]
  )

  const openFind = useCallback((): void => {
    setFindOpen(true)
    requestAnimationFrame(() => findInputRef.current?.select())
  }, [])

  const closeFind = useCallback((): void => {
    setFindOpen(false)
    search.reset()
    scrollContainerRef.current?.focus()
  }, [scrollContainerRef, search])

  // Cmd/Ctrl+F opens the find bar whenever this PDF is the focused pane's
  // shown tab, wherever keyboard focus or the pointer is (like Chrome).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
      if (event.key.toLowerCase() !== 'f') return
      if (!isActiveRef.current || useTabStore.getState().activeTabId !== tab.id) return
      event.preventDefault()
      openFind()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [openFind, tab.id])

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

  const toolbarActions = (
    <>
      <button
        type="button"
        className="preview-frame-icon-button"
        aria-label="Outline"
        data-tooltip="Outline"
        aria-pressed={panelOpen}
        data-active={panelOpen ? 'true' : undefined}
        onClick={() => setPanelOpen((open) => !open)}
      >
        <ListTree className="w-4 h-4" />
      </button>
      <button
        type="button"
        className="preview-frame-icon-button"
        aria-label="Find in document"
        data-tooltip="Find (⌘F)"
        aria-pressed={findOpen}
        data-active={findOpen ? 'true' : undefined}
        onClick={() => (findOpen ? closeFind() : openFind())}
      >
        <Search className="w-4 h-4" />
      </button>
      <button
        type="button"
        className="preview-frame-icon-button"
        aria-label="Fit width"
        data-tooltip="Fit width"
        onClick={() => applyFit('width')}
      >
        <MoveHorizontal className="w-4 h-4" />
      </button>
      <button
        type="button"
        className="preview-frame-icon-button"
        aria-label="Fit page"
        data-tooltip="Fit page"
        onClick={() => applyFit('page')}
      >
        <Maximize2 className="w-4 h-4" />
      </button>
      <button
        type="button"
        className="preview-frame-icon-button"
        aria-label="Rotate 90 degrees"
        data-tooltip="Rotate"
        onClick={rotate}
      >
        <RotateCw className="w-4 h-4" />
      </button>
    </>
  )

  return (
    <div className="flex h-full">
      {panelOpen && (
        <div className="w-56 shrink-0 overflow-auto border-r border-border-gray bg-surface">
          {outline.length === 0 ? (
            <p className="px-3 py-3 text-xs text-muted-text">No outline in this document.</p>
          ) : (
            <OutlineTree nodes={outline} onNavigate={navigateToDest} depth={0} />
          )}
        </div>
      )}
      <div className="relative h-full min-w-0 flex-1">
        {findOpen && (
          <FindBar
            inputRef={findInputRef}
            query={search.query}
            onQueryChange={search.setQuery}
            statusLabel={search.indexing ? 'Indexing…' : search.statusLabel}
            canStep={search.matches.length > 0}
            onStep={search.step}
            onClose={closeFind}
            placeholder="Find in document"
          />
        )}
        <DocumentViewer
          backgroundClassName="preview-gutter"
          scrollContainerRef={scrollContainerRef}
          tabId={tab.id}
          toolbarActions={toolbarActions}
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
            const rendered =
              renderRange !== null && index >= renderRange[0] && index <= renderRange[1]
            const rotated = rotation % 180 !== 0
            const boxW = (rotated ? height : width) * scale
            const boxH = (rotated ? width : height) * scale
            return (
              <div key={index} ref={pageRef(index)} data-pdf-page={index + 1}>
                <PreviewSurface>
                  <div className="relative" style={{ width: boxW, height: boxH }}>
                    {rendered && (
                      <PageCanvas
                        // The canvas persists across scale; a render-generation
                        // guard (not a remount) prevents stale paints, so zooming
                        // never blanks the page.
                        document={document}
                        pageNumber={index + 1}
                        scale={scale}
                        rotation={rotation}
                        queue={queue}
                        onRenderError={setRenderError}
                        highlights={search.segmentsByPage.get(index) ?? EMPTY_HIGHLIGHTS}
                        onActiveHighlight={handleActiveHighlight}
                        onNavigateToDest={navigateToDest}
                      />
                    )}
                  </div>
                </PreviewSurface>
              </div>
            )
          })}
        </DocumentViewer>
      </div>
    </div>
  )
}
