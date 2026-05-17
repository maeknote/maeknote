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
  /** True for the workspace-scoped .maek settings folder */
  isWorkspaceSettings?: boolean
}

export interface Folder {
  id: string
  name: string
  path: string
}
