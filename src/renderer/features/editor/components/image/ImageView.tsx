import { useMemo, useState, type SyntheticEvent } from 'react'
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import { basename, dirname, resolvePath, toFileUrl } from '@renderer/lib/pathUtils'

interface ImageExtensionOptions {
  notePath?: string
}

function isExternalSource(src: string): boolean {
  return /^(https?:|data:|file:)/i.test(src)
}

function resolveImageSource(src: string, notePath?: string): string | null {
  if (!src) return null
  if (isExternalSource(src)) return src
  if (src.startsWith('/')) return toFileUrl(src)
  if (!notePath) return null
  return toFileUrl(resolvePath(dirname(notePath), src))
}

export function ImageView(props: NodeViewProps) {
  const src = typeof props.node.attrs.src === 'string' ? props.node.attrs.src : ''
  const alt = typeof props.node.attrs.alt === 'string' ? props.node.attrs.alt : ''
  const title = typeof props.node.attrs.title === 'string' ? props.node.attrs.title : ''
  const notePath = (props.extension.options as ImageExtensionOptions | undefined)?.notePath
  const [isBroken, setIsBroken] = useState(false)

  const resolvedSrc = useMemo(() => resolveImageSource(src, notePath), [notePath, src])
  const fallbackLabel = alt || title || basename(src) || 'Missing image'

  const handleError = (_event: SyntheticEvent<HTMLImageElement>) => {
    setIsBroken(true)
  }

  const handleLoad = () => {
    setIsBroken(false)
  }

  return (
    <NodeViewWrapper as="figure" className="maek-image-node" data-drag-handle>
      {!resolvedSrc || isBroken ? (
        <div className="maek-image-fallback" contentEditable={false}>
          <div className="maek-image-fallback-label">{fallbackLabel}</div>
          {src && <div className="maek-image-fallback-path">{src}</div>}
        </div>
      ) : (
        <img
          src={resolvedSrc}
          alt={alt}
          title={title || undefined}
          className="maek-image-render"
          contentEditable={false}
          draggable={false}
          onError={handleError}
          onLoad={handleLoad}
        />
      )}
    </NodeViewWrapper>
  )
}
