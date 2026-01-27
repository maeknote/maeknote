// Type definitions for File Explorer

export interface FileNode {
  id: string
  name: string
  parent: string | null
  isDir: boolean
}

export interface Folder {
  id: string
  name: string
  path: string
}
