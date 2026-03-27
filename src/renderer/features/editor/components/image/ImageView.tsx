import { useEffect, useMemo, useState } from 'react'
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import { basename, dirname, resolvePath } from '@renderer/lib/pathUtils'
import { bytesToBlobUrl, inferMimeFromPath } from '../preview/utils'

type ResolvedImageSource =
  | { kind: 'none' }
  | { kind: 'direct'; src: string }
  | { kind: 'file'; filePath: string }

const imageBlobUrlCache = new Map<string, string>()
const imageBlobUrlPromiseCache = new Map<string, Promise<string>>()

function isDirectRenderableUrl(value: string): boolean {
  return /^(data:|blob:|https?:)/i.test(value)
}

function toFilePathFromUrl(value: string): string | null {
  try {
    const url = new URL(value)
    if (url.protocol !== 'file:') return null
    return decodeURIComponent(url.pathname)
  } catch {
    return null
  }
}

function resolveImageSource(props: NodeViewProps, src: string): ResolvedImageSource {
  const trimmed = src.trim()
  if (!trimmed) return { kind: 'none' }

  if (isDirectRenderableUrl(trimmed)) {
    return { kind: 'direct', src: trimmed }
  }

  if (/^file:\/\//i.test(trimmed)) {
    const filePath = toFilePathFromUrl(trimmed)
    return filePath ? { kind: 'file', filePath } : { kind: 'none' }
  }

  if (trimmed.startsWith('/')) {
    return { kind: 'file', filePath: trimmed }
  }

  const notePath = typeof props.extension.options.notePath === 'string' ? props.extension.options.notePath : ''
  if (!notePath) return { kind: 'none' }

  return {
    kind: 'file',
    filePath: resolvePath(dirname(notePath), trimmed)
  }
}

async function loadImageBlobUrl(filePath: string): Promise<string> {
  const cached = imageBlobUrlCache.get(filePath)
  if (cached) return cached

  const pending = imageBlobUrlPromiseCache.get(filePath)
  if (pending) return pending

  const nextPromise = window.api.readPreviewSource(filePath).then((result) => {
    if (!result.success) {
      throw new Error(result.error)
    }

    const mimeType = result.mime ?? inferMimeFromPath(filePath)
    const blobUrl = bytesToBlobUrl(result.bytes, mimeType)
    imageBlobUrlCache.set(filePath, blobUrl)
    imageBlobUrlPromiseCache.delete(filePath)
    return blobUrl
  }).catch((error) => {
    imageBlobUrlPromiseCache.delete(filePath)
    throw error
  })

  imageBlobUrlPromiseCache.set(filePath, nextPromise)
  return nextPromise
}

export function ImageView(props: NodeViewProps) {
  const src = typeof props.node.attrs.src === 'string' ? props.node.attrs.src : ''
  const alt = typeof props.node.attrs.alt === 'string' ? props.node.attrs.alt : ''
  const fallbackLabel = alt || basename(src) || 'Image'
  const notePath = typeof props.extension.options.notePath === 'string' ? props.extension.options.notePath : ''
  const resolvedSource = useMemo(() => resolveImageSource(props, src), [notePath, src])
  const [renderSrc, setRenderSrc] = useState('')
  const [hasLoadError, setHasLoadError] = useState(false)

  useEffect(() => {
    setHasLoadError(false)
    setRenderSrc('')

    if (resolvedSource.kind === 'none') {
      return
    }

    if (resolvedSource.kind === 'direct') {
      setRenderSrc(resolvedSource.src)
      return
    }

    let cancelled = false
    void loadImageBlobUrl(resolvedSource.filePath)
      .then((blobUrl) => {
        if (!cancelled) {
          setRenderSrc(blobUrl)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHasLoadError(true)
        }
      })

    return () => {
      cancelled = true
    }
  }, [resolvedSource])

  return (
    <NodeViewWrapper as="figure" className="maek-note-image-node" data-drag-handle>
      {renderSrc && !hasLoadError ? (
        <img
          src={renderSrc}
          alt={alt || fallbackLabel}
          className="maek-note-image-render"
          draggable={false}
          contentEditable={false}
          loading="lazy"
          onError={() => setHasLoadError(true)}
        />
      ) : null}
      <div className="maek-note-image-fallback" contentEditable={false} hidden={!!renderSrc && !hasLoadError}>
        <div className="maek-note-image-fallback-label">{fallbackLabel}</div>
        <div className="maek-note-image-fallback-status">Failed to load image preview</div>
        {src && <div className="maek-note-image-fallback-path">{src}</div>}
      </div>
    </NodeViewWrapper>
  )
}
