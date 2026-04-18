import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import type { PreviewFormatProps } from './types'
import { PreviewErrorView } from './PreviewErrorView'
import { arrayBufferToBase64, inferMimeFromPath } from './utils'
import { useTabScrollPersistence } from '../../hooks/useTabScrollPersistence'

export function ImagePreviewPane({ tab, source }: PreviewFormatProps): ReactElement {
  const [loadError, setLoadError] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const imageSrc = useMemo(() => {
    const mimeType = source.mime ?? inferMimeFromPath(source.filePath)
    return `data:${mimeType};base64,${arrayBufferToBase64(source.bytes)}`
  }, [source.bytes, source.filePath, source.mime])

  useEffect(() => {
    setLoadError(null)
  }, [imageSrc])

  useTabScrollPersistence(tab.id, scrollRef)

  if (loadError) {
    return <PreviewErrorView message={loadError} />
  }

  return (
    <div ref={scrollRef} className="h-full overflow-auto bg-warm-concrete px-5 py-5">
      <div className="mx-auto flex min-h-full max-w-6xl items-center justify-center">
        <img
          src={imageSrc}
          alt={tab.name}
          className="block max-h-[calc(100vh-12rem)] max-w-full object-contain select-none"
          draggable={false}
          onLoad={() => setLoadError(null)}
          onError={() => setLoadError('Failed to render image preview.')}
        />
      </div>
    </div>
  )
}
