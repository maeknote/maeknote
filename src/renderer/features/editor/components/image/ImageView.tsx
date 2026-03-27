import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import { basename } from '@renderer/lib/pathUtils'

export function ImageView(props: NodeViewProps) {
  const src = typeof props.node.attrs.src === 'string' ? props.node.attrs.src : ''
  const alt = typeof props.node.attrs.alt === 'string' ? props.node.attrs.alt : ''
  const fallbackLabel = alt || basename(src) || 'Image'

  return (
    <NodeViewWrapper as="figure" className="maek-note-image-node" data-drag-handle>
      <div className="maek-note-image-fallback" contentEditable={false}>
        <div className="maek-note-image-fallback-label">{fallbackLabel}</div>
        <div className="maek-note-image-fallback-status">Image embeds are temporarily unavailable</div>
        {src && <div className="maek-note-image-fallback-path">{src}</div>}
      </div>
    </NodeViewWrapper>
  )
}
