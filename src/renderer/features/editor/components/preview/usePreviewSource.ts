import { previewDiskStats } from '../../services/externalFileSync'
import { useTabStore } from '../../stores/tabStore'
import { useEffect, useState } from 'react'
import { recordAsyncLoadError } from '@renderer/shared/diagnostics/diagnostics'
import type { PreviewFormat } from '../../types'
import type { PreviewSource } from './types'

interface PreviewSourceState {
  source: PreviewSource | null
  loading: boolean
  error: string | null
}

const sourceCache = new Map<string, { nonce: number; source: PreviewSource }>()

const MAX_SOURCE_CACHE_BYTES = 128 * 1024 * 1024
function trimSourceCache(): void {
  let bytes = [...sourceCache.values()].reduce(
    (sum, entry) => sum + entry.source.bytes.byteLength,
    0
  )
  for (const [key, entry] of sourceCache) {
    if (bytes <= MAX_SOURCE_CACHE_BYTES && sourceCache.size <= 8) break
    bytes -= entry.source.bytes.byteLength
    sourceCache.delete(key)
  }
}
useTabStore.subscribe((state) => {
  const paths = new Set(state.tabs.map((tab) => tab.id))
  for (const [key, entry] of sourceCache)
    if (!paths.has(entry.source.filePath)) sourceCache.delete(key)
})

function getSourceCacheKey(filePath: string, preferredFormat: PreviewFormat | null): string {
  return `${filePath}::${preferredFormat ?? 'auto'}`
}

/**
 * Drop a cached source so an evicted preview holds no bytes. The next visit
 * reads the file again.
 */
export function releasePreviewSource(
  filePath: string,
  preferredFormat: PreviewFormat | null
): void {
  sourceCache.delete(getSourceCacheKey(filePath, preferredFormat))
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

        previewDiskStats.set(filePath, { ...result.diskStat, nonce: previewNonce })
        if (canUseCache) {
          sourceCache.delete(cacheKey)
          sourceCache.set(cacheKey, { nonce: previewNonce, source: result })
          trimSourceCache()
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
        recordAsyncLoadError(`preview-source-${preferredFormat ?? 'auto'}`, error)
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
