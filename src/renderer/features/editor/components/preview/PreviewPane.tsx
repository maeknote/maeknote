import { useEffect, useRef, type ReactElement } from 'react'
import type { PreviewPaneProps } from './types'
import { PreviewErrorView } from './PreviewErrorView'
import { PreviewLoadingView } from './PreviewLoadingView'
import { usePreviewSource } from './usePreviewSource'
import { PdfPreviewPane } from './PdfPreviewPane'
import { DocxPreviewPane } from './DocxPreviewPane'
import { SheetPreviewPane } from './SheetPreviewPane'
import { PptxFlatPreviewPane } from './PptxFlatPreviewPane'
import { ImagePreviewPane } from './ImagePreviewPane'
import { TextPreviewPane } from './TextPreviewPane'
import { HtmlPreviewPane } from './HtmlPreviewPane'

export function PreviewPane({
  tab,
  isActive = true,
  onSourceSize
}: PreviewPaneProps): ReactElement {
  const { source, loading, error } = usePreviewSource(tab.id, tab.previewNonce, tab.previewFormat)

  const sizeCallback = useRef(onSourceSize)
  sizeCallback.current = onSourceSize
  useEffect(() => {
    if (source) sizeCallback.current?.(source.bytes.byteLength)
  }, [source])

  if (!tab.previewFormat) {
    return <PreviewErrorView message="Missing preview format metadata." />
  }

  if (loading) {
    return <PreviewLoadingView label={`Preparing ${tab.previewFormat.toUpperCase()} preview...`} />
  }

  if (error || !source) {
    return <PreviewErrorView message={error ?? 'Failed to read preview source.'} />
  }

  if (source.rendererKind === 'pdf') {
    return <PdfPreviewPane tab={tab} source={source} />
  }

  if (source.rendererKind === 'docx-html') {
    return <DocxPreviewPane tab={tab} source={source} />
  }

  if (source.rendererKind === 'sheet') {
    return <SheetPreviewPane tab={tab} source={source} />
  }

  if (source.rendererKind === 'pptx-flat') {
    return <PptxFlatPreviewPane tab={tab} source={source} />
  }

  if (source.rendererKind === 'image') {
    return <ImagePreviewPane tab={tab} source={source} />
  }

  if (source.rendererKind === 'text') {
    return <TextPreviewPane tab={tab} source={source} />
  }

  if (source.rendererKind === 'html') {
    return <HtmlPreviewPane tab={tab} source={source} isActive={isActive} />
  }

  return <PreviewErrorView message="This file format is not currently supported for preview." />
}
