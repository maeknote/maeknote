import { useCallback, useEffect, useMemo, useState } from 'react'
import type { OpenMediaStreamResult } from '@shared/types'

export const UNPLAYABLE_VIDEO = "This video can't be played here."

// A stream can stop working while its player is still on screen: the window
// opened more streams than main keeps, or the file was replaced and main no
// longer serves the old file. The player then reopens the stream a few times.
const MAX_REOPENS = 3
const MEDIA_ERR_DECODE = 3

interface Recovery {
  key: string
  reopens: number
  /** The current stream came from a reopen and has not played yet. */
  reopening: boolean
  resumeAt: number
  failedUrl: string
}

export interface MediaStreamState {
  /** The stream URL, empty while it opens or after it failed. */
  url: string
  loading: boolean
  /** Why the video cannot be shown, empty otherwise. */
  error: string
  /** Where playback stood when the previous stream stopped working. */
  resumeAt: number
  /** Call from the player's loadedmetadata event. */
  onPlayable(video: HTMLVideoElement): void
  /** Call from the player's error event. */
  onPlayerError(video: HTMLVideoElement): void
}

const freshRecovery = (key: string): Recovery => ({
  key,
  reopens: 0,
  reopening: false,
  resumeAt: 0,
  failedUrl: ''
})

export function useMediaStream(filePath: string | null, nonce?: number): MediaStreamState {
  const key = `${filePath ?? ''}\0${nonce ?? ''}`
  const [stored, setRecovery] = useState<Recovery>(() => freshRecovery(key))
  const recovery = stored.key === key ? stored : freshRecovery(key)
  const request = useMemo(
    () => ({ filePath, nonce, reopens: recovery.reopens }),
    [filePath, nonce, recovery.reopens]
  )
  const [response, setResponse] = useState<{
    request: typeof request
    result: OpenMediaStreamResult
  } | null>(null)

  useEffect(() => {
    if (!request.filePath) return
    let disposed = false
    let token: string | null = null
    const close = (value: string): void => {
      void window.api.closeMediaStream(value).catch(() => {})
    }

    void window.api.openMediaStream(request.filePath).then(
      (result) => {
        if (disposed) {
          if (result.success) close(result.token)
          return
        }
        if (result.success) token = result.token
        setResponse({ request, result })
      },
      () => {
        if (!disposed) {
          setResponse({ request, result: { success: false, error: 'Could not open the video.' } })
        }
      }
    )

    return () => {
      disposed = true
      if (token) close(token)
    }
  }, [request])

  const result = response?.request === request ? response.result : null
  const streamUrl = result?.success ? result.url : ''
  const update = useCallback(
    (change: (current: Recovery) => Recovery) =>
      setRecovery((previous) => change(previous.key === key ? previous : freshRecovery(key))),
    [key]
  )
  const onPlayable = useCallback(
    (video: HTMLVideoElement) => {
      if (!streamUrl || video.getAttribute('src') !== streamUrl) return
      update((current) => (current.reopening ? { ...current, reopening: false } : current))
    },
    [streamUrl, update]
  )
  const onPlayerError = useCallback(
    (video: HTMLVideoElement) => {
      if (!streamUrl || video.getAttribute('src') !== streamUrl) return
      const canReopen = video.error?.code !== MEDIA_ERR_DECODE
      const resumeAt = video.currentTime
      update((current) =>
        !canReopen || current.reopening || current.reopens >= MAX_REOPENS
          ? { ...current, failedUrl: streamUrl }
          : { ...current, reopens: current.reopens + 1, reopening: true, resumeAt }
      )
    },
    [streamUrl, update]
  )

  const error =
    result && !result.success
      ? result.error
      : streamUrl && recovery.failedUrl === streamUrl
        ? UNPLAYABLE_VIDEO
        : ''
  return {
    url: error ? '' : streamUrl,
    loading: !!filePath && !result,
    error,
    resumeAt: recovery.resumeAt,
    onPlayable,
    onPlayerError
  }
}
