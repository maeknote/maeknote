import type { PreviewPaneProps } from './types'
import { PreviewErrorView } from './PreviewErrorView'
import { PreviewLoadingView } from './PreviewLoadingView'
import { usePreviewSource } from './usePreviewSource'
import { PdfPreviewPane } from './PdfPreviewPane'
import { DocxPreviewPane } from './DocxPreviewPane'
import { SheetPreviewPane } from './SheetPreviewPane'
import { PptxFlatPreviewPane } from './PptxFlatPreviewPane'
import { ImagePreviewPane } from './ImagePreviewPane'

export function PreviewPane({ tab }: PreviewPaneProps) {
  const { source, loading, error } = usePreviewSource(tab.id, tab.previewNonce)

  if (!tab.previewFormat) {
    return <PreviewErrorView message="Missing preview format metadata." />
  }

  if (loading) {
    return <PreviewLoadingView label={`Preparing ${tab.previewFormat.toUpperCase()} preview...`} />
  }

  if (error || !source) {
    return <PreviewErrorView message={error ?? 'Failed to read preview source.'} />
  }

  if (source.format === 'pdf') {
    return <PdfPreviewPane tab={tab} source={source} />
  }

  if (source.format === 'docx') {
    return <DocxPreviewPane tab={tab} source={source} />
  }

  if (source.format === 'csv' || source.format === 'xlsx') {
    return <SheetPreviewPane tab={tab} source={source} />
  }

  if (source.format === 'pptx') {
    return <PptxFlatPreviewPane tab={tab} source={source} />
  }

  if (source.format === 'image') {
    return <ImagePreviewPane tab={tab} source={source} />
  }

  return <PreviewErrorView message="This preview format is not supported yet." />
}
