import { useEffect, useState } from 'react'
import type { PreviewSource } from './types'

interface PreviewSourceState {
  source: PreviewSource | null
  loading: boolean
  error: string | null
}

const sourceCache = new Map<string, { nonce: number; source: PreviewSource }>()

export function usePreviewSource(filePath: string, previewNonce: number): PreviewSourceState {
  const [state, setState] = useState<PreviewSourceState>(() => {
    const cached = sourceCache.get(filePath)
    if (cached && cached.nonce === previewNonce) {
      return { source: cached.source, loading: false, error: null }
    }
    return { source: null, loading: true, error: null }
  })

  useEffect(() => {
    let cancelled = false
    const cached = sourceCache.get(filePath)
    if (cached && cached.nonce === previewNonce) {
      setState({ source: cached.source, loading: false, error: null })
      return () => {
        cancelled = true
      }
    }

    setState({ source: null, loading: true, error: null })

    void window.api.readPreviewSource(filePath).then((result) => {
      if (cancelled) return

      if (!result.success) {
        setState({ source: null, loading: false, error: result.error })
        return
      }

      sourceCache.set(filePath, { nonce: previewNonce, source: result })
      setState({ source: result, loading: false, error: null })
    })

    return () => {
      cancelled = true
    }
  }, [filePath, previewNonce])

  return state
}
