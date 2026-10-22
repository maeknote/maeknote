import type { FileNode } from '@shared/types'

const indexes = new WeakMap<FileNode[], Map<string, FileNode>>()
export function getTreeIndex(files: FileNode[]): ReadonlyMap<string, FileNode> {
  let index = indexes.get(files)
  if (!index) {
    index = new Map(files.map((file) => [file.id, file]))
    indexes.set(files, index)
  }
  return index
}
