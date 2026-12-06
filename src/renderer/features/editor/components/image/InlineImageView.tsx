import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import { basename } from '@renderer/lib/pathUtils'
import { VideoPlayer } from '../VideoPlayer'
import { useNoteMediaSource } from './useNoteMediaSource'

export function InlineImageView({ extension, node }: NodeViewProps) {
  const src = String(node.attrs.src ?? '')
  const { isVideo, video, renderSrc, status, onImageLoad, onImageError } = useNoteMediaSource(
    src,
    extension.options.notePath
  )
  const label = String(node.attrs.alt || basename(src) || (isVideo ? 'Video' : 'Image'))
  const title = node.attrs.title == null ? undefined : String(node.attrs.title)

  return (
    <NodeViewWrapper as="span" className="maek-inline-media" data-drag-handle>
      {!renderSrc ? (
        <span className="maek-inline-media-label" title={status}>
          {label}
        </span>
      ) : isVideo ? (
        <VideoPlayer
          key={renderSrc}
          src={renderSrc}
          title={title}
          aria-label={label}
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
          alt={label}
          title={title}
          loading="lazy"
          draggable={false}
          onLoad={(event) => onImageLoad(event.currentTarget)}
          onError={(event) => onImageError(event.currentTarget)}
        />
      )}
    </NodeViewWrapper>
  )
}
