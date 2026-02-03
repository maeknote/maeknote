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
  onUpdate?: (content: string) => void
  onSave?: (content: string) => void
}

export type { Editor, JSONContent }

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
