// The backlink index.

export interface BacklinksGetRequest {
  workspacePath: string
  /** Absolute path of the note (or folder) whose backlinks to list. */
  path: string
}

export interface BacklinkItem {
  /** Absolute path of the note that links here. */
  sourcePath: string
  /** The same note, workspace-relative. */
  relativePath: string
  /** Lines that link here (1-based, whole file) with their plain text. */
  snippets: Array<{ line: number; text: string }>
}

export type BacklinksGetResult =
  | { success: true; items: BacklinkItem[] }
  | { success: false; error: string }

export type BacklinksRebuildResult =
  | { success: true; sources: number }
  | { success: false; error: string }

/** Main → renderer after the index changed. Targets are workspace-relative. */
export interface BacklinksChangedEvent {
  workspacePath: string
  targets: string[]
}

/** Main → renderer: whether the index of a workspace is being reconciled with disk. */
export interface BacklinksStatusEvent {
  workspacePath: string
  updating: boolean
}
