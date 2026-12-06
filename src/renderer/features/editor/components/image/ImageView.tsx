import { useCallback, useRef, useState } from 'react'
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import { Trash2 } from 'lucide-react'
import { basename } from '@renderer/lib/pathUtils'
import { useImageResizeStore } from '../../stores/imageResizeStore'
import { useNoteMediaSource } from './useNoteMediaSource'
import { VideoPlayer } from '../VideoPlayer'

const DEFAULT_WIDTH_PERCENT = 50
const MAX_WIDTH_PERCENT = 100
const MIN_WIDTH_PERCENT = 15

export function ImageView(props: NodeViewProps) {
  const { deleteNode, selected } = props
  const src = typeof props.node.attrs.src === 'string' ? props.node.attrs.src : ''
  const alt = typeof props.node.attrs.alt === 'string' ? props.node.attrs.alt : ''
  const notePath = props.extension.options.notePath
  const { isVideo, filePath, video, renderSrc, status, onImageLoad, onImageError } =
    useNoteMediaSource(src, notePath)
  const mediaLabel = isVideo ? 'Video' : 'Image'
  const fallbackLabel = alt || basename(src) || mediaLabel

  // --- Resize state (session only) ---
  const resizeKey = notePath && src ? `${notePath}::${src}` : ''
  const storedSize = useImageResizeStore((s) => (resizeKey ? s.sizes[resizeKey] : undefined))
  const setStoredSize = useImageResizeStore((s) => s.setSize)
  // During drag, use local override; otherwise use store value (survives tab switches)
  const [dragWidthPercent, setDragWidthPercent] = useState<number | null>(null)
  const [isResizing, setIsResizing] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const widthPercent = dragWidthPercent ?? storedSize ?? DEFAULT_WIDTH_PERCENT

  // --- Delete handler ---
  const handleDelete = useCallback(() => {
    if (filePath?.includes('/.maek-assets/')) {
      window.api.deleteFile(filePath) // fire-and-forget
    }
    deleteNode()
  }, [filePath, deleteNode])

  // --- Resize handler ---
  const handleResizeStart = useCallback(
    (direction: 'right' | 'bottom' | 'corner', e: React.MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const container = containerRef.current?.parentElement
      const media = containerRef.current?.querySelector('img, video')
      if (!container || !media) return

      const containerWidth = container.getBoundingClientRect().width
      const rect = media.getBoundingClientRect()
      if (!containerWidth || !rect.height) return
      const aspectRatio = rect.width / rect.height
      const startX = e.clientX
      const startY = e.clientY
      const startPercent = widthPercent

      setIsResizing(true)
      let lastPercent = startPercent

      const onMove = (ev: MouseEvent): void => {
        const dx = ev.clientX - startX
        const dy = ev.clientY - startY
        let deltaPercent: number
        if (direction === 'right') {
          deltaPercent = (dx / containerWidth) * 100
        } else if (direction === 'bottom') {
          deltaPercent = ((dy * aspectRatio) / containerWidth) * 100
        } else {
          deltaPercent = ((dx + dy * aspectRatio) / 2 / containerWidth) * 100
        }
        const next = Math.round(
          Math.max(MIN_WIDTH_PERCENT, Math.min(MAX_WIDTH_PERCENT, startPercent + deltaPercent))
        )
        lastPercent = next
        setDragWidthPercent(next)
      }

      const onUp = (): void => {
        document.removeEventListener('mousemove', onMove)
        document.removeEventListener('mouseup', onUp)
        setIsResizing(false)
        setDragWidthPercent(null)
        if (resizeKey) setStoredSize(resizeKey, lastPercent)
      }

      document.addEventListener('mousemove', onMove)
      document.addEventListener('mouseup', onUp)
    },
    [widthPercent, resizeKey, setStoredSize]
  )

  const nodeClassName = `maek-note-image-node${selected ? ' is-selected' : ''}${isResizing ? ' is-resizing' : ''}`

  return (
    <NodeViewWrapper as="figure" className={nodeClassName} data-drag-handle>
      {renderSrc ? (
        <div
          ref={containerRef}
          className="maek-note-image-container"
          style={{ width: `${widthPercent}%` }}
        >
          {isVideo ? (
            <VideoPlayer
              key={renderSrc}
              src={renderSrc}
              aria-label={fallbackLabel}
              className="maek-note-image-render"
              contentEditable={false}
              pauseOutsideViewport
              startAt={video.resumeAt}
              onLoadedMetadata={(event) => video.onPlayable(event.currentTarget)}
              onError={(event) => video.onPlayerError(event.currentTarget)}
            />
          ) : (
            <img
              key={renderSrc}
              src={renderSrc}
              alt={fallbackLabel}
              className="maek-note-image-render"
              draggable={false}
              contentEditable={false}
              loading="lazy"
              onLoad={(event) => onImageLoad(event.currentTarget)}
              onError={(event) => onImageError(event.currentTarget)}
            />
          )}
          <button
            type="button"
            className="maek-note-image-delete preview-frame-icon-button focus-bg"
            contentEditable={false}
            onClick={handleDelete}
            aria-label={`Delete ${mediaLabel.toLowerCase()}`}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <div
            className="maek-note-image-resize-handle-right"
            contentEditable={false}
            onMouseDown={(e) => handleResizeStart('right', e)}
          />
          <div
            className="maek-note-image-resize-handle-bottom"
            contentEditable={false}
            onMouseDown={(e) => handleResizeStart('bottom', e)}
          />
          <div
            className="maek-note-image-resize-handle-corner"
            contentEditable={false}
            onMouseDown={(e) => handleResizeStart('corner', e)}
          />
        </div>
      ) : (
        <div className="maek-note-image-fallback" contentEditable={false}>
          <div className="maek-note-image-fallback-label">{fallbackLabel}</div>
          <div className="maek-note-image-fallback-status">{status}</div>
          {src && <div className="maek-note-image-fallback-path">{src}</div>}
        </div>
      )}
    </NodeViewWrapper>
  )
}
