// Type definitions for File Explorer

export interface FileNode {
  id: string
  name: string
  parent: string | null
  isDir: boolean
  /** True if this directory is registered as a database (rendered as a leaf note in the tree) */
  isDatabase?: boolean
  /** When true, this database folder is being browsed as a regular folder */
  browseAsFolder?: boolean
  /** True if this directory is a meeting folder backed by note.md */
  isMeeting?: boolean
  /** True for a managed settings folder */
  isWorkspaceSettings?: boolean
  /** Specific managed settings folder type when known */
  workspaceSettingsKind?: 'maek' | 'codex' | 'claude'
}

export interface Folder {
  id: string
  name: string
  path: string
}
