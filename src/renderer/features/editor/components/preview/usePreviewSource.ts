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

function shouldCachePreviewSource(preferredFormat: PreviewFormat | null): boolean {
  return preferredFormat !== 'html'
}

export function usePreviewSource(
  filePath: string,
  previewNonce: number,
  preferredFormat: PreviewFormat | null
): PreviewSourceState {
  const cacheKey = getSourceCacheKey(filePath, preferredFormat)
  const canUseCache = shouldCachePreviewSource(preferredFormat)
  const [state, setState] = useState<PreviewSourceState>(() => {
    const cached = canUseCache ? sourceCache.get(cacheKey) : undefined
    if (cached && cached.nonce === previewNonce) {
      return { source: cached.source, loading: false, error: null }
    }
    return { source: null, loading: true, error: null }
  })

  useEffect(() => {
    let cancelled = false
    const cached = canUseCache ? sourceCache.get(cacheKey) : undefined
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

    void window.api
      .readPreviewSource(filePath, preferredFormat ?? undefined)
      .then((result) => {
        if (cancelled) {
          // Nobody will show this page, so release its mount right away.
          if (result.success && result.htmlPage) {
            void window.api.customPageUnmount(result.htmlPage.mountId)
          }
          return
        }

        if (!result.success) {
          setState({ source: null, loading: false, error: result.error })
          return
        }

        if (canUseCache) {
          sourceCache.set(cacheKey, { nonce: previewNonce, source: result })
        }
        setState({ source: result, loading: false, error: null })
      })
      .catch((error) => {
        console.error('[Preview] source read failed:', {
          filePath,
          preferredFormat,
          previewNonce,
          error
        })
        if (cancelled) return
        setState({
          source: null,
          loading: false,
          error: error instanceof Error ? error.message : 'Failed to read preview source.'
        })
      })

    return () => {
      cancelled = true
    }
  }, [cacheKey, canUseCache, filePath, preferredFormat, previewNonce])

  return state
}
