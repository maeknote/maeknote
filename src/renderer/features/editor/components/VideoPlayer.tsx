import { useEffect, useRef, type ComponentProps } from 'react'

type VideoPlayerProps = ComponentProps<'video'> & {
  active?: boolean
  pauseOutsideViewport?: boolean
  /** Seconds to seek to once the video's metadata loads. */
  startAt?: number
}

/** Native controls are shared by file previews and videos embedded in notes. */
export function VideoPlayer({
  active = true,
  pauseOutsideViewport = false,
  startAt = 0,
  onLoadedMetadata,
  ...props
}: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const video = videoRef.current
    return () => video?.pause()
  }, [])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    const pauseWhenHidden = (): void => {
      if (!active || document.hidden) video.pause()
    }
    pauseWhenHidden()
    document.addEventListener('visibilitychange', pauseWhenHidden)
    const observer = pauseOutsideViewport
      ? new IntersectionObserver(([entry]) => {
          if (!entry.isIntersecting && !video.matches(':fullscreen')) video.pause()
        })
      : null
    observer?.observe(video)

    return () => {
      document.removeEventListener('visibilitychange', pauseWhenHidden)
      observer?.disconnect()
    }
  }, [active, pauseOutsideViewport])

  return (
    <video
      {...props}
      ref={videoRef}
      controls
      preload="metadata"
      playsInline
      draggable={false}
      onLoadedMetadata={(event) => {
        const video = event.currentTarget
        if (startAt > 0 && startAt < video.duration) video.currentTime = startAt
        onLoadedMetadata?.(event)
      }}
    />
  )
}
