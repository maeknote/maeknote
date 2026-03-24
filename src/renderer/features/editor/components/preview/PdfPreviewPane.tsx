import { useEffect, useMemo, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import {
  GlobalWorkerOptions,
  getDocument,
  type PDFDocumentProxy,
  type RenderTask,
} from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PreviewFormatProps } from './types'
import { PreviewErrorView } from './PreviewErrorView'

GlobalWorkerOptions.workerSrc = pdfWorkerUrl

interface PageCanvasProps {
  document: PDFDocumentProxy
  pageNumber: number
  scale: number
}

function PageCanvas({ document, pageNumber, scale }: PageCanvasProps) {
  const [canvasRef, setCanvasRef] = useState<HTMLCanvasElement | null>(null)

  useEffect(() => {
    if (!canvasRef) return

    let cancelled = false
    let currentRender: RenderTask | null = null

    void document.getPage(pageNumber).then((page) => {
      if (cancelled) return

      const viewport = page.getViewport({ scale })
      const context = canvasRef.getContext('2d')
      if (!context) return

      const outputScale = window.devicePixelRatio || 1
      canvasRef.width = Math.floor(viewport.width * outputScale)
      canvasRef.height = Math.floor(viewport.height * outputScale)
      canvasRef.style.width = `${viewport.width}px`
      canvasRef.style.height = `${viewport.height}px`
      context.setTransform(outputScale, 0, 0, outputScale, 0, 0)

      currentRender = page.render({ canvasContext: context, viewport, canvas: canvasRef })
      void currentRender.promise.catch((error: unknown) => {
        if ((error as { name?: string }).name !== 'RenderingCancelledException') {
          console.error('[PdfPreviewPane] render error:', error)
        }
      })
    })

    return () => {
      cancelled = true
      currentRender?.cancel()
    }
  }, [canvasRef, document, pageNumber, scale])

  return <canvas ref={setCanvasRef} className="rounded-lg shadow-[0_12px_36px_rgba(15,23,42,0.12)]" />
}

export function PdfPreviewPane({ source }: PreviewFormatProps) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [scale, setScale] = useState(1.1)

  const bytes = useMemo(() => new Uint8Array(source.bytes), [source.bytes])

  useEffect(() => {
    let cancelled = false
    const task = getDocument({ data: bytes })

    void task.promise
      .then((nextDocument) => {
        if (!cancelled) {
          setDocument(nextDocument)
          setError(null)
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

  if (!document) {
    return (
      <div className="h-full flex items-center justify-center bg-surface">
        <div className="text-sm text-muted-text">Preparing PDF preview...</div>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col bg-[#d7d9df]">
      <div className="h-12 shrink-0 border-b border-black/10 bg-white/75 backdrop-blur px-6 flex items-center justify-between">
        <div className="text-xs text-muted-text">
          {document.numPages} page{document.numPages === 1 ? '' : 's'}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setScale((value) => Math.max(0.6, value - 0.1))}
            className="w-8 h-8 rounded-full hover:bg-surface-overlay flex items-center justify-center text-muted-text hover:text-neutral-ink transition-colors"
            aria-label="Zoom out"
          >
            <Minus className="w-4 h-4" />
          </button>
          <span className="w-14 text-center text-xs text-neutral-ink">{Math.round(scale * 100)}%</span>
          <button
            type="button"
            onClick={() => setScale((value) => Math.min(2.4, value + 0.1))}
            className="w-8 h-8 rounded-full hover:bg-surface-overlay flex items-center justify-center text-muted-text hover:text-neutral-ink transition-colors"
            aria-label="Zoom in"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto px-6 py-6">
        <div className="flex flex-col items-center gap-6">
          {Array.from({ length: document.numPages }, (_, index) => (
            <PageCanvas key={index + 1} document={document} pageNumber={index + 1} scale={scale} />
          ))}
        </div>
      </div>
    </div>
  )
}
