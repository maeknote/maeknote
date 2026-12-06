import { useCallback, useEffect, useRef, type ReactElement } from 'react'
import type { PreviewPaneProps, PreviewSource } from './types'
import { PreviewErrorView } from './PreviewErrorView'
import { PreviewLoadingView } from './PreviewLoadingView'
import { usePreviewSource } from './usePreviewSource'
import { PreviewRenderBytesContext } from './previewResources'
import { usePreviewRenderer, type LazyPreviewRenderer } from './previewRenderers'
import { SheetPreviewPane } from './SheetPreviewPane'
import { ImagePreviewPane } from './ImagePreviewPane'
import { TextPreviewPane } from './TextPreviewPane'
import { HtmlPreviewPane } from './HtmlPreviewPane'
import { VideoPreviewPane } from './VideoPreviewPane'
import { XlsxPreviewPane } from './XlsxPreviewPane'

export function PreviewPane(props: PreviewPaneProps): ReactElement {
  if (props.tab.previewFormat === 'video') return <VideoPreviewPane {...props} />
  return props.tab.previewFormat === 'xlsx' ? (
    <XlsxPreviewPane {...props} />
  ) : (
    <BytePreviewPane {...props} />
  )
}

function BytePreviewPane({ tab, isActive = true, onResources }: PreviewPaneProps): ReactElement {
  const { source, loading, error } = usePreviewSource(tab.id, tab.previewNonce, tab.previewFormat)

  // Reports go straight to the owner without re-rendering this pane.
  const resourcesCallback = useRef(onResources)
  resourcesCallback.current = onResources
  const sourceRef = useRef(source)
  sourceRef.current = source
  const renderBytesRef = useRef(0)

  const lazyKind = source ? lazyRendererFor(source) : null
  const { Renderer, error: rendererError } = usePreviewRenderer(lazyKind)

  useEffect(() => {
    resourcesCallback.current?.({
      source: source?.bytes ?? null,
      renderBytes: renderBytesRef.current
    })
  }, [source])

  const reportRenderBytes = useCallback((bytes: number): void => {
    if (renderBytesRef.current === bytes) return
    renderBytesRef.current = bytes
    resourcesCallback.current?.({ source: sourceRef.current?.bytes ?? null, renderBytes: bytes })
  }, [])

  if (!tab.previewFormat) {
    return <PreviewErrorView message="Missing preview format metadata." />
  }

  if (loading) {
    return <PreviewLoadingView label={`Preparing ${tab.previewFormat.toUpperCase()} preview...`} />
  }

  if (error || !source) {
    return <PreviewErrorView message={error ?? 'Failed to read preview source.'} />
  }

  if (rendererError) {
    return <PreviewErrorView message={rendererError} />
  }

  if (lazyKind && !Renderer) {
    return <PreviewLoadingView label={`Preparing ${tab.previewFormat.toUpperCase()} preview...`} />
  }

  return (
    <PreviewRenderBytesContext.Provider value={reportRenderBytes}>
      {renderFormat()}
    </PreviewRenderBytesContext.Provider>
  )

  function renderFormat(): ReactElement {
    if (Renderer) {
      return <Renderer tab={tab} source={source!} isActive={isActive} />
    }
    switch (source!.rendererKind) {
      case 'sheet':
        return <SheetPreviewPane tab={tab} source={source!} />
      case 'image':
        return <ImagePreviewPane tab={tab} source={source!} />
      case 'text':
        return <TextPreviewPane tab={tab} source={source!} />
      case 'html':
        return <HtmlPreviewPane tab={tab} source={source!} isActive={isActive} />
      default:
        return (
          <PreviewErrorView message="This file format is not currently supported for preview." />
        )
    }
  }
}

/** Formats whose renderer lives in a separate chunk (see previewRenderers.ts). */
function lazyRendererFor(source: PreviewSource): LazyPreviewRenderer | null {
  switch (source.rendererKind) {
    case 'pdf':
      return 'pdf'
    case 'docx-html':
      return 'docx'
    case 'pptx-flat':
      return 'pptx'
    default:
      return null
  }
}
