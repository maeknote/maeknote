import { useEffect, useState } from 'react'
import type { PreviewFormat } from '../../types'
import type { PreviewSource } from './types'

interface PreviewSourceState {
  source: PreviewSource | null
  loading: boolean
  error: string | null
}

const sourceCache = new Map<string, { nonce: number; source: PreviewSource }>()

function getSourceCacheKey(filePath: string, preferredFormat: PreviewFormat | null): string {
  return `${filePath}::${preferredFormat ?? 'auto'}`
}

export function usePreviewSource(
  filePath: string,
  previewNonce: number,
  preferredFormat: PreviewFormat | null
): PreviewSourceState {
  const cacheKey = getSourceCacheKey(filePath, preferredFormat)
  const [state, setState] = useState<PreviewSourceState>(() => {
    const cached = sourceCache.get(cacheKey)
    if (cached && cached.nonce === previewNonce) {
      return { source: cached.source, loading: false, error: null }
    }
    return { source: null, loading: true, error: null }
  })

  useEffect(() => {
    let cancelled = false
    const cached = sourceCache.get(cacheKey)
    if (cached && cached.nonce === previewNonce) {
      queueMicrotask(() => {
        if (!cancelled) {
          setState({ source: cached.source, loading: false, error: null })
        }
      })
      return () => {
        cancelled = true
      }
    }

    queueMicrotask(() => {
      if (!cancelled) {
        setState({ source: null, loading: true, error: null })
      }
    })

    void window.api.readPreviewSource(filePath, preferredFormat ?? undefined).then((result) => {
      if (cancelled) return

      if (!result.success) {
        setState({ source: null, loading: false, error: result.error })
        return
      }

      sourceCache.set(cacheKey, { nonce: previewNonce, source: result })
      setState({ source: result, loading: false, error: null })
    })

    return () => {
      cancelled = true
    }
  }, [cacheKey, filePath, preferredFormat, previewNonce])

  return state
}
