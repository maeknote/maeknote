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

export interface PptxTextRun {
  /** Run text; a line break (`a:br`) is a run whose text is '\n'. */
  text: string
  bold: boolean
  italic: boolean
  underline: boolean
  color: string
  fontSizePx: number
  /** CSS font-family list, or null to inherit. */
  fontFamily: string | null
}

export interface PptxParagraph {
  runs: PptxTextRun[]
  align: 'left' | 'center' | 'right' | 'justify'
  /** Bullet glyph or auto-number label; null when the paragraph has none. */
  bullet: string | null
  bulletColor: string | null
  /** Left margin of wrapped lines (`marL`), in slide pixels. */
  marginLeftPx: number
  /** First-line offset relative to the margin (`indent`, usually negative for bullets). */
  indentPx: number
  /** Size used for empty lines and the bullet glyph. */
  fontSizePx: number
  /** Unitless CSS line-height. */
  lineHeight: number
  spaceBeforePx: number
}

export interface PptxShapeStroke {
  color: string
  widthPx: number
  dashed: boolean
  headArrow: boolean
  tailArrow: boolean
}

/** A slide shape: optional preset geometry plus optional rich text. */
export interface PptxSlideShapeBlock {
  id: string
  kind: 'shape'
  xPct: number
  yPct: number
  widthPct: number
  heightPct: number
  rotationDeg: number
  flipH: boolean
  flipV: boolean
  /** SVG path in shape-local pixels, or null when only text is drawn. */
  geometry: { d: string; closed: boolean } | null
  fill: string | null
  stroke: PptxShapeStroke | null
  paragraphs: PptxParagraph[]
  anchor: 'top' | 'middle' | 'bottom'
  insetsPx: { left: number; top: number; right: number; bottom: number }
  wrap: boolean
  /** Plain text of all paragraphs (memory accounting). */
  text: string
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

export type PptxSlideBlock = PptxSlideShapeBlock | PptxSlideImageBlock | PptxSlideTableBlock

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
    value === 'video' ||
    value === 'text' ||
    value === 'code' ||
    value === 'html'
  )
}
