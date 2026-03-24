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
  tabId: string
  initialContent: string
  onUpdate?: (content: string) => void
  onSave?: (content: string) => void
}

export type TabViewKind = 'editor' | 'unsupported'
export type LineEnding = '\n' | '\r\n'

export type { Editor, JSONContent }

export interface FrontmatterState {
  hasFrontmatter: boolean
  raw: string | null
  savedRaw: string | null
  expanded: boolean
  wrap: boolean
  validationError: string | null
  lineEnding: LineEnding
}

export interface TabOpenPayload {
  bodyContent: string
  frontmatter: FrontmatterState
  viewKind: TabViewKind
}

// Tab types
export interface TabItem {
  /** Unique identifier - absolute file path */
  id: string
  /** File name (including extension) */
  name: string
  /** Parent folder name (for disambiguation when duplicate names exist) */
  parentName: string
  /** Current editor body content */
  bodyContent: string
  /** Body content at last save */
  savedBodyContent: string
  /** YAML front matter state */
  frontmatter: FrontmatterState
  /** View mode for this tab */
  viewKind: TabViewKind
  /** Whether this is a preview (temporary) tab */
  isPreview: boolean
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
