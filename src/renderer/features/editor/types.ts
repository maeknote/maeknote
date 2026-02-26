import type { Editor } from '@tiptap/react'
import type { JSONContent } from '@tiptap/core'

export interface EditorContent {
  type: 'doc'
  content: JSONContent[]
}

export interface EditorState {
  isDirty: boolean
  content: string
}

export interface EditorPaneProps {
  initialContent: string
  initialScrollTop?: number
  onUpdate?: (content: string) => void
  onSave?: (content: string) => void
}

export type { Editor, JSONContent }

// Tab types
export interface TabItem {
  /** Unique identifier - absolute file path */
  id: string
  /** File name (including extension) */
  name: string
  /** Parent folder name (for disambiguation when duplicate names exist) */
  parentName: string
  /** Current editor content */
  content: string
  /** Content at last save (for dirty detection) */
  savedContent: string
  /** Whether this is a preview (temporary) tab */
  isPreview: boolean
  /** Scroll position (in-memory only, not persisted) */
  scrollTop: number
}

// Table types
export interface TableInfo {
  pos: number
  node: unknown
  rowCount: number
  colCount: number
  rect: DOMRect | null
}

export interface GripPosition {
  index: number
  top: number
  left: number
  width: number
  height: number
}

export interface RowGripData {
  rowIndex: number
  isHeader: boolean
  top: number
  height: number
}

export interface ColumnGripData {
  colIndex: number
  left: number
  width: number
}

export interface TableOverlayProps {
  editor: Editor | null
}

export interface GripProps {
  index: number
  isHeader?: boolean
  onDragStart: (index: number) => void
  onDragEnd: () => void
  onMenuOpen: (index: number, position: { x: number; y: number }) => void
}

export interface PhantomTriggerProps {
  type: 'row' | 'column'
  onClick: () => void
}

export interface TableContextMenuProps {
  type: 'row' | 'column'
  position: { x: number; y: number }
  targetIndex: number
  onAction: (action: TableMenuAction) => void
  onClose: () => void
}

export type TableMenuAction =
  | 'addRowAbove'
  | 'addRowBelow'
  | 'deleteRow'
  | 'addColumnLeft'
  | 'addColumnRight'
  | 'deleteColumn'
