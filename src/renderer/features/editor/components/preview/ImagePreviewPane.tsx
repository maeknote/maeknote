import { useEffect, useRef, useState, type ReactElement } from 'react'
import type { PreviewFormatProps } from './types'
import { PreviewErrorView } from './PreviewErrorView'
import { inferMimeFromPath } from './utils'
import { useReportRenderBytes } from './previewResources'
import { useTabScrollPersistence } from '../../hooks/useTabScrollPersistence'

export function ImagePreviewPane({ tab, source }: PreviewFormatProps): ReactElement {
  const [loadError, setLoadError] = useState<string | null>(null)
  const [imageSrc, setImageSrc] = useState<string | null>(null)
  const [decodedBytes, setDecodedBytes] = useState(0)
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

  useTabScrollPersistence(tab.id, scrollRef)

  if (loadError) {
    return <PreviewErrorView message={loadError} />
  }

  return (
    <div ref={scrollRef} className="h-full overflow-auto bg-warm-concrete px-5 py-5">
      <div className="mx-auto flex min-h-full max-w-6xl items-center justify-center">
        {imageSrc && (
          <img
            src={imageSrc}
            alt={tab.name}
            className="block max-h-[calc(100vh-12rem)] max-w-full object-contain select-none"
            draggable={false}
            onLoad={(event) => {
              setLoadError(null)
              const image = event.currentTarget
              setDecodedBytes(image.naturalWidth * image.naturalHeight * 4)
            }}
            onError={() => setLoadError('Failed to render image preview.')}
          />
        )}
      </div>
    </div>
  )
}
