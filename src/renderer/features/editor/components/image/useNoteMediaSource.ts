import { useEffect, useMemo, useRef, useState } from 'react'
import { dirname, resolvePath } from '@renderer/lib/pathUtils'
import { hasUrlScheme } from '@shared/workspaceLinks'
import { noteMediaKind } from '@shared/noteMedia'
import { useMediaStream } from '../../hooks/useMediaStream'
import { NOTE_IMAGE_LIMITS, noteImageResources, type ImageLease } from './imageResources'

type ResolvedMediaSource =
  | { kind: 'none' }
  | { kind: 'direct'; src: string }
  | { kind: 'file'; filePath: string }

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

function resolveMediaSource(src: string, notePath: string): ResolvedMediaSource {
  const trimmed = src.trim()
  if (!trimmed) return { kind: 'none' }

  if (isDirectRenderableUrl(trimmed)) {
    return { kind: 'direct', src: trimmed }
  }

  if (/^file:\/\//i.test(trimmed)) {
    const filePath = toFilePathFromUrl(trimmed)
    return filePath ? { kind: 'file', filePath } : { kind: 'none' }
  }

  if (trimmed.startsWith('//')) return { kind: 'direct', src: trimmed }

  if (trimmed.startsWith('/')) {
    return { kind: 'file', filePath: resolvePath('/', trimmed) }
  }

  if (hasUrlScheme(trimmed) || !notePath) return { kind: 'none' }

  return {
    kind: 'file',
    filePath: resolvePath(dirname(notePath), trimmed)
  }
}

export function useNoteMediaSource(src: string, notePath: string) {
  const resolvedSource = useMemo(() => resolveMediaSource(src, notePath), [notePath, src])
  const isVideo = noteMediaKind(src.trim()) === 'video'
  const filePath = resolvedSource.kind === 'file' ? resolvedSource.filePath : null
  const video = useMediaStream(isVideo ? filePath : null)
  const image = useImageSource(isVideo ? null : resolvedSource)

  if (isVideo) {
    return {
      isVideo,
      filePath,
      video,
      renderSrc: video.url,
      status: filePath ? video.error || 'Loading video...' : 'Video source is unavailable.',
      onImageLoad: image.onImageLoad,
      onImageError: image.onImageError
    }
  }
  return { isVideo, filePath, video, ...image }
}

function useImageSource(source: ResolvedMediaSource | null) {
  const [loaded, setLoaded] = useState<{
    source: ResolvedMediaSource
    url: string
    error?: string
  } | null>(null)
  const activeLease = useRef<ImageLease | null>(null)
  const leaseUrl = useRef('')
  const current = loaded?.source === source ? loaded : null

  useEffect(() => {
    if (source?.kind !== 'file') return
    let disposed = false
    let lease: ImageLease | null = null
    const load = (): void => {
      if (disposed) return
      const previous = lease
      const next = noteImageResources.acquire(source.filePath, load)
      lease = next
      activeLease.current = next
      leaseUrl.current = ''
      previous?.release()
      setLoaded(null)
      void next.ready.then(
        ({ url }) => {
          if (disposed || lease !== next) return
          leaseUrl.current = url
          setLoaded({ source, url })
        },
        (error: unknown) => {
          if (disposed || lease !== next) return
          next.release()
          activeLease.current = null
          setLoaded({
            source,
            url: '',
            error: error instanceof Error ? error.message : 'Failed to load image preview.'
          })
        }
      )
    }
    load()

    return () => {
      disposed = true
      lease?.release()
      activeLease.current = null
    }
  }, [source])

  const renderSrc = current?.error
    ? ''
    : source?.kind === 'direct'
      ? source.src
      : (current?.url ?? '')
  const fail = (error: string): void => {
    if (!source) return
    activeLease.current?.release()
    activeLease.current = null
    setLoaded({ source, url: '', error })
  }
  return {
    renderSrc,
    status:
      current?.error ??
      (source?.kind === 'none' ? 'Image source is unavailable.' : 'Loading image preview...'),
    onImageLoad(image: HTMLImageElement) {
      const lease = activeLease.current
      if (lease && image.src !== leaseUrl.current) return
      const accepted = lease
        ? lease.reportDimensions(image.naturalWidth, image.naturalHeight)
        : image.naturalWidth * image.naturalHeight <= NOTE_IMAGE_LIMITS.imagePixels
      if (!accepted) fail('Image dimensions exceed the preview memory limit.')
    },
    onImageError(image: HTMLImageElement) {
      if (activeLease.current && image.src !== leaseUrl.current) return
      fail('Failed to load image preview.')
    }
  }
}
