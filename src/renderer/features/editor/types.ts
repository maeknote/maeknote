import type { ReactNode } from 'react'
import type { FileBaseline, PreviewFormat } from '@shared/types'
import type { MarkdownAdmissionFailure } from '@shared/documentAdmission'

export interface EditorPaneProps {
  tabId: string
  initialContent: string
  onUpdate?: (content: string) => void
  onSave?: (content: string) => void
  /** Shown above the note body inside the scroll area (Properties). */
  header?: ReactNode
  /** Shown under the note body inside the scroll area (Backlinks). */
  footer?: ReactNode
}

export type { PreviewFormat }
export type LineEnding = '\n' | '\r\n'

export type FrontmatterViewMode = 'raw' | 'properties'

export interface FrontmatterState {
  hasFrontmatter: boolean
  raw: string | null
  savedRaw: string | null
  expanded: boolean
  validationError: string | null
  lineEnding: LineEnding
  /**
   * Exact text between the closing fence and the body as read from disk.
   * Undefined for frontmatter created in the app (canonical blank line).
   */
  bodySeparator?: string
  /** Byte order mark read before the opening fence, kept on save. */
  bom?: string
  viewMode: FrontmatterViewMode
}

interface TabFileContent {
  bodyContent: string
  frontmatter: FrontmatterState
  /** Raw file content as read from disk (frontmatter + body), preserved verbatim. */
  diskFileContent: string
  /** Disk state the content was read from; saves are checked against it. */
  diskBaseline: FileBaseline | null
}

export type TabOpenPayload =
  | (TabFileContent & { viewKind: 'editor'; previewFormat: null; blockedReason?: never })
  | (TabFileContent & {
      viewKind: 'preview' | 'database' | 'unsupported'
      previewFormat: PreviewFormat | null
      blockedReason?: never
    })
  | {
      viewKind: 'blocked'
      previewFormat: null
      blockedReason: MarkdownAdmissionFailure
      bodyContent: ''
      frontmatter: FrontmatterState
      diskFileContent: ''
      diskBaseline: null
    }

// Tab types
export type TabItem = TabOpenPayload & {
  /** Unique identifier - absolute file path */
  id: string
  /** File name (including extension) */
  name: string
  /** Parent folder name (for disambiguation when duplicate names exist) */
  parentName: string
  /** Body content at last save */
  savedBodyContent: string
  /** Increments when a preview should reload its source bytes */
  previewNonce: number
  /** Whether this is a temporary tab that is replaced by the next ephemeral open */
  isEphemeral: boolean
  /** Whether this tab is opened inside a popup (center peek) and should be hidden from the tab bar */
  isPopup?: boolean
  /**
   * Runtime editor session id. Stable across rename/move (unlike `id`, which is
   * the path), so saves and input buffers follow the document, not the path.
   */
  sessionId: string
  /** Per-tab save state; absent means idle. */
  saveState?: TabSaveState
  /**
   * Body content after Tiptap parse → re-serialize round-trip, captured at mount or after
   * a disk-side change is applied. Empty string when not yet computed.
   * Used to distinguish "user actually edited" from "Tiptap normalized the markdown".
   */
  diskNormalizedBody: string
}

export type TabSaveStatus = 'idle' | 'saving' | 'saved' | 'conflict' | 'error'

export interface TabSaveState {
  status: TabSaveStatus
  /** A rejected pending field must not be treated as successfully flushed. */
  code?: 'admission'
  /** Human-readable reason for `conflict` / `error`. */
  message?: string
  /** For conflicts: whether the file changed or disappeared on disk. */
  conflict?: 'changed' | 'deleted'
}

export interface TabGroup {
  id: string
  title: string
  color: string
  tabIds: string[]
  collapsed: boolean
}

export type EditorSplitLayout =
  | 'single'
  | 'columns-2'
  | 'columns-3'
  | 'rows-2'
  | 'rows-3'
  | 'grid-2x2'

export interface EditorSplitPane {
  id: string
  tabIds: string[]
  activeTabId: string | null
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

export type TableMenuAction =
  | 'addRowAbove'
  | 'addRowBelow'
  | 'deleteRow'
  | 'addColumnLeft'
  | 'addColumnRight'
  | 'deleteColumn'
