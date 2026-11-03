import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import type { PreviewFormatProps } from './types'
import { PreviewErrorView } from './PreviewErrorView'
import { inferMimeFromPath } from './utils'
import { useReportRenderBytes } from './previewResources'
import { useTabPreviewScale } from '../../hooks/useTabPreviewScale'
import { useAnchoredPreviewZoom } from './useAnchoredPreviewZoom'
import { DocumentViewer } from './DocumentViewer'

const clampScale = (value: number): number => Math.min(8, Math.max(0.1, value))

export function ImagePreviewPane({ tab, source }: PreviewFormatProps): ReactElement {
  const [loadError, setLoadError] = useState<string | null>(null)
  const [imageSrc, setImageSrc] = useState<string | null>(null)
  const [decodedBytes, setDecodedBytes] = useState(0)
  const [scale, setScale] = useTabPreviewScale(tab.id, 0)
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 })
  const [viewport, setViewport] = useState({ width: 0, height: 0 })
  const imageRef = useRef<HTMLImageElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  // An object URL avoids a base64 copy of the image; it is revoked with the view.
  useEffect(() => {
    const mimeType = source.mime ?? inferMimeFromPath(source.filePath)
    const url = URL.createObjectURL(new Blob([source.bytes], { type: mimeType }))
    setImageSrc(url)
    setLoadError(null)
    setDecodedBytes(0)
    return () => URL.revokeObjectURL(url)
  }, [source.bytes, source.filePath, source.mime])

  // Blob copy plus decoded pixels.
  useReportRenderBytes(imageSrc ? source.bytes.byteLength + decodedBytes : 0)

  const fitScale =
    dimensions.width && viewport.width
      ? clampScale(
          Math.min(1, viewport.width / dimensions.width, viewport.height / dimensions.height)
        )
      : 1
  const effectiveScale = scale || fitScale
  useAnchoredPreviewZoom({
    scrollContainerRef: scrollRef,
    zoomContentRef: imageRef,
    scale: effectiveScale,
    setScale,
    clampScale
  })

  useLayoutEffect(() => {
    const container = scrollRef.current
    if (!container) return
    const observer = new ResizeObserver(() =>
      setViewport({
        width: Math.max(1, container.clientWidth - 40),
        height: Math.max(1, container.clientHeight - 40)
      })
    )
    observer.observe(container)
    return () => observer.disconnect()
  }, [loadError])

  if (loadError) {
    return <PreviewErrorView message={loadError} />
  }

  return (
    <DocumentViewer
      tabId={tab.id}
      scrollContainerRef={scrollRef}
      backgroundClassName="bg-warm-concrete"
      contentClassName="min-h-full w-max min-w-full justify-center"
      zoom={{
        scale: effectiveScale,
        onZoomOut: () => setScale(clampScale(effectiveScale - 0.1)),
        onZoomIn: () => setScale(clampScale(effectiveScale + 0.1))
      }}
      toolbarActions={
        <>
          <button className="preview-frame-chip" onClick={() => setScale(0)}>
            Fit
          </button>
          <button className="preview-frame-chip" onClick={() => setScale(1)}>
            Actual size
          </button>
        </>
      }
    >
      {imageSrc && (
        <img
          ref={imageRef}
          src={imageSrc}
          alt={tab.name}
          className="block max-w-none shrink-0 select-none"
          style={
            dimensions.width
              ? {
                  width: dimensions.width * effectiveScale,
                  height: dimensions.height * effectiveScale
                }
              : undefined
          }
          draggable={false}
          onLoad={(event) => {
            setLoadError(null)
            const image = event.currentTarget
            setDecodedBytes(image.naturalWidth * image.naturalHeight * 4)
            setDimensions({ width: image.naturalWidth, height: image.naturalHeight })
          }}
          onError={() => setLoadError('Failed to render image preview.')}
        />
      )}
    </DocumentViewer>
  )
}
