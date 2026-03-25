import { useEffect, useMemo, useState, type ReactElement } from 'react'
import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentProxy,
  type RenderTask
} from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PreviewFormatProps } from './types'
import { PreviewErrorView } from './PreviewErrorView'
import { PagedPreviewFrame } from './PagedPreviewFrame'
import { PreviewSurface } from './PreviewSurface'
import {
  BundledCMapReaderFactory,
  BundledStandardFontDataFactory,
  BundledWasmFactory
} from './pdfAssetFactories'
import { useAnchoredPreviewZoom } from './useAnchoredPreviewZoom'
import { usePagedPreviewNavigation } from './usePagedPreviewNavigation'

GlobalWorkerOptions.workerSrc = pdfWorkerUrl

const MIN_SCALE = 0.6
const MAX_SCALE = 2.4

function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value))
}

interface PageCanvasProps {
  document: PDFDocumentProxy
  pageNumber: number
  scale: number
  onRenderError: (message: string) => void
}

function PageCanvas({ document, pageNumber, scale, onRenderError }: PageCanvasProps): ReactElement {
  const [canvasRef, setCanvasRef] = useState<HTMLCanvasElement | null>(null)

  useEffect(() => {
    if (!canvasRef) return

    let cancelled = false
    let currentRender: RenderTask | null = null

    void document
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled) return

        const viewport = page.getViewport({ scale })
        const outputScale = window.devicePixelRatio || 1
        const transform = outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0]

        canvasRef.width = Math.floor(viewport.width * outputScale)
        canvasRef.height = Math.floor(viewport.height * outputScale)
        canvasRef.style.width = `${viewport.width}px`
        canvasRef.style.height = `${viewport.height}px`

        currentRender = page.render({ canvas: canvasRef, viewport, transform })
        void currentRender.promise.catch((error: unknown) => {
          if ((error as { name?: string }).name !== 'RenderingCancelledException') {
            const message = error instanceof Error ? error.message : 'Failed to render PDF page'
            console.error('[PdfPreviewPane] render error:', error)
            onRenderError(message)
          }
        })
      })
      .catch((error: unknown) => {
        if (cancelled) return
        const message = error instanceof Error ? error.message : 'Failed to load PDF page'
        console.error('[PdfPreviewPane] page load error:', error)
        onRenderError(message)
      })

    return () => {
      cancelled = true
      currentRender?.cancel()
    }
  }, [canvasRef, document, onRenderError, pageNumber, scale])

  return <canvas ref={setCanvasRef} className="block" />
}

export function PdfPreviewPane({ source }: PreviewFormatProps): ReactElement {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [renderError, setRenderError] = useState<string | null>(null)
  const [scale, setScale] = useState(1)

  const bytes = useMemo(() => source.bytes.slice(0), [source.bytes])
  const {
    itemInput,
    scrollContainerRef,
    setItemRef,
    setItemInput,
    startEditingItemInput,
    commitItemInput,
    handleItemInputKeyDown
  } = usePagedPreviewNavigation({
    itemCount: document?.numPages ?? 0,
    layoutVersion: scale,
    resetKey: bytes
  })

  useAnchoredPreviewZoom({ scrollContainerRef, scale, setScale, clampScale })

  useEffect(() => {
    let cancelled = false
    const task = getDocument({
      data: new Uint8Array(bytes),
      CMapReaderFactory: BundledCMapReaderFactory,
      StandardFontDataFactory: BundledStandardFontDataFactory,
      WasmFactory: BundledWasmFactory,
      useWorkerFetch: false
    })

    void task.promise
      .then((nextDocument) => {
        if (!cancelled) {
          setDocument(nextDocument)
          setError(null)
          setRenderError(null)
        }
      })
      .catch((nextError: Error) => {
        if (!cancelled) {
          setDocument(null)
          setError(nextError.message)
        }
      })

    return () => {
      cancelled = true
      task.destroy()
    }
  }, [bytes])

  if (error) {
    return <PreviewErrorView message={error} />
  }

  if (renderError) {
    return <PreviewErrorView message={renderError} />
  }

  if (!document) {
    return (
      <div className="h-full flex items-center justify-center bg-surface">
        <div className="text-sm text-muted-text">Preparing PDF preview...</div>
      </div>
    )
  }

  return (
    <PagedPreviewFrame
      totalItems={document.numPages}
      itemInput={itemInput}
      scale={scale}
      scrollContainerRef={scrollContainerRef}
      inputAriaLabel="Current page"
      onItemInputChange={setItemInput}
      onItemInputFocus={startEditingItemInput}
      onItemInputBlur={commitItemInput}
      onItemInputKeyDown={handleItemInputKeyDown}
      onZoomOut={() => setScale((value) => clampScale(value - 0.1))}
      onZoomIn={() => setScale((value) => clampScale(value + 0.1))}
    >
      {Array.from({ length: document.numPages }, (_, index) => (
        <div
          key={index + 1}
          ref={(element) => {
            setItemRef(index, element)
          }}
        >
          <PreviewSurface>
            <PageCanvas
              document={document}
              pageNumber={index + 1}
              scale={scale}
              onRenderError={setRenderError}
            />
          </PreviewSurface>
        </div>
      ))}
    </PagedPreviewFrame>
  )
}
