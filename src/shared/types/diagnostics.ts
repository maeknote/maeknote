// What a crashed or blank window reports.

/**
 * A renderer-originated diagnostics record forwarded to the main-process JSONL
 * log. The main logger redacts and bounds the payload; the renderer must not
 * include document bodies, base64, or full absolute paths.
 */
export interface DiagnosticsRecordRequest {
  category:
    | 'renderer-error'
    | 'renderer-rejection'
    | 'view-boundary'
    | 'async-load-error'
    | 'document-opened'
    | 'tree-dnd'
    | 'external-sync'
    | 'workspace-open'
  sessionId?: string | null
  message?: string
  stack?: string
  componentStack?: string
  /** Identifier of the view/boundary that failed (not a file path). */
  view?: string
  /** Last opened document format, e.g. 'markdown' | 'xlsx'. */
  format?: string
  /** Byte count of the last opened document. */
  byteCount?: number
  /** workspace-open: ms from the start of the open until the tree is in. */
  treeMs?: number
  /** workspace-open: ms from the start of the open until saved tabs are back. */
  tabsMs?: number
  /** workspace-open: entries in the scanned tree. */
  entries?: number
  /** workspace-open: tabs were restored before the tree arrived. */
  tabsFirst?: boolean
}
