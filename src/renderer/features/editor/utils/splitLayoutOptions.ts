import {
  Columns2,
  Columns3,
  Grid2X2,
  LayoutPanelLeft,
  Rows2,
  Rows3,
  Square,
  type LucideIcon
} from 'lucide-react'
import type { EditorSplitLayout } from '../types'

/** Preset shortcuts shared by the split menu and the tab icon. */
export const SPLIT_LAYOUT_OPTIONS: Array<{
  layout: EditorSplitLayout
  label: string
  icon: LucideIcon
}> = [
  { layout: 'single', label: 'Single Pane', icon: Square },
  { layout: 'columns-2', label: 'Two Columns', icon: Columns2 },
  { layout: 'columns-3', label: 'Three Columns', icon: Columns3 },
  { layout: 'rows-2', label: 'Two Rows', icon: Rows2 },
  { layout: 'rows-3', label: 'Three Rows', icon: Rows3 },
  { layout: 'grid-2x2', label: 'Two by Two Grid', icon: Grid2X2 }
]

/** The icon for a split tab: its preset, or a generic one for a shape built by hand. */
export function splitLayoutIcon(layout: EditorSplitLayout | null): LucideIcon {
  return SPLIT_LAYOUT_OPTIONS.find((option) => option.layout === layout)?.icon ?? LayoutPanelLeft
}
