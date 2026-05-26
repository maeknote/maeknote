import { useEffect, useMemo, useState, type ReactElement } from 'react'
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
  const [textLayerRef, setTextLayerRef] = useState<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!canvasRef || !textLayerRef) return

    let cancelled = false
    let currentRender: RenderTask | null = null
    let currentTextLayer: TextLayer | null = null

    void document
      .getPage(pageNumber)
      .then(async (page: PDFPageProxy) => {
        if (cancelled) return

        const viewport = page.getViewport({ scale })
        const outputScale = window.devicePixelRatio || 1
        const transform = outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0]

        canvasRef.width = Math.floor(viewport.width * outputScale)
        canvasRef.height = Math.floor(viewport.height * outputScale)
        canvasRef.style.width = `${viewport.width}px`
        canvasRef.style.height = `${viewport.height}px`

        textLayerRef.replaceChildren()
        textLayerRef.style.width = `${viewport.width}px`
        textLayerRef.style.height = `${viewport.height}px`

        currentRender = page.render({ canvas: canvasRef, viewport, transform })
        const textContent = await page.getTextContent()
        if (cancelled) return

        currentTextLayer = new TextLayer({
          textContentSource: textContent,
          container: textLayerRef,
          viewport
        })

        await Promise.all([currentRender.promise, currentTextLayer.render()])
      })
      .catch((error: unknown) => {
        if ((error as { name?: string }).name === 'RenderingCancelledException' || cancelled) {
          return
        }
        const message = error instanceof Error ? error.message : 'Failed to render PDF page'
        console.error('[PdfPreviewPane] render error:', error)
        onRenderError(message)
      })

    return () => {
      cancelled = true
      currentRender?.cancel()
      currentTextLayer?.cancel()
    }
  }, [canvasRef, document, onRenderError, pageNumber, scale, textLayerRef])

  return (
    <div className="relative">
      <canvas ref={setCanvasRef} className="block" />
      <div
        ref={setTextLayerRef}
        className="absolute inset-0 select-text overflow-hidden"
        style={{ color: 'transparent', mixBlendMode: 'multiply' }}
      />
    </div>
  )
}

export function PdfPreviewPane({ tab, source }: PreviewFormatProps): ReactElement {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [renderError, setRenderError] = useState<string | null>(null)
  const [scale, setScale] = useTabPreviewScale(tab.id)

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
        totalItems: document.numPages,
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
      {Array.from({ length: document.numPages }, (_, index) => {
        const pageNumber = index + 1

        return (
          <div
            key={pageNumber}
            ref={(element) => {
              setItemRef(index, element)
            }}
          >
            <PreviewSurface>
              <PageCanvas
                document={document}
                pageNumber={pageNumber}
                scale={scale}
                onRenderError={setRenderError}
              />
            </PreviewSurface>
          </div>
        )
      })}
    </DocumentViewer>
  )
}
