import type { PreviewFormat, TabItem } from '../../types'
import type { ReadPreviewSourceResult } from '@shared/types'
import type { PreviewResourceReport } from './retainedPreviewBudget'

export type { PreviewResourceReport }

export interface PreviewPaneProps {
  tab: TabItem
  /** Source buffer and render memory estimate, reported when either changes. */
  onResources?: (report: PreviewResourceReport) => void
  /**
   * False while the preview stays mounted but is not shown (e.g. a retained
   * background tab). HTML pages pause recurring timers while inactive.
   */
  isActive?: boolean
}

export type PreviewSource = Extract<ReadPreviewSourceResult, { success: true }>

export interface PreviewFormatProps {
  tab: TabItem
  source: PreviewSource
  isActive?: boolean
}

export interface SheetTableData {
  name: string
  rows: string[][]
}

export interface PptxSlideTextBlock {
  id: string
  kind: 'text'
  xPct: number
  yPct: number
  widthPct: number
  heightPct: number
  text: string
  fontSizePx: number
  color: string | null
  fill: string | null
}

export interface PptxSlideImageBlock {
  id: string
  kind: 'image'
  xPct: number
  yPct: number
  widthPct: number
  heightPct: number
  dataUrl: string
}

export interface PptxSlideTableBlock {
  id: string
  kind: 'table'
  xPct: number
  yPct: number
  widthPct: number
  heightPct: number
  rows: string[][]
}

export type PptxSlideBlock = PptxSlideTextBlock | PptxSlideImageBlock | PptxSlideTableBlock

export interface PptxSlideData {
  id: string
  title: string
  background: string | null
  blocks: PptxSlideBlock[]
}

export interface PptxDeckData {
  width: number
  height: number
  slides: PptxSlideData[]
}

export function isPreviewFormat(value: string): value is PreviewFormat {
  return (
    value === 'pdf' ||
    value === 'docx' ||
    value === 'csv' ||
    value === 'xlsx' ||
    value === 'pptx' ||
    value === 'image' ||
    value === 'text' ||
    value === 'code' ||
    value === 'html'
  )
}
