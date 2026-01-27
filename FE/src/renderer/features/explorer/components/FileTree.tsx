import { useMemo } from 'react'
import { Tree } from 'react-arborist'
import { FileNode } from './FileNode'
import type { FileNode as FileNodeType } from '../types'

// Extended type for nested tree structure
interface TreeNode extends FileNodeType {
  children?: TreeNode[]
}

interface FileTreeProps {
  data: FileNodeType[]
  onSelect?: (node: FileNodeType | null) => void
}

// Transform flat array to nested tree structure
function buildTree(flatData: FileNodeType[]): TreeNode[] {
  const map = new Map<string, TreeNode>()
  const roots: TreeNode[] = []

  // Create nodes with empty children arrays
  flatData.forEach((item) => {
    map.set(item.id, { ...item, children: [] })
  })

  // Build parent-child relationships
  flatData.forEach((item) => {
    const node = map.get(item.id)!
    if (item.parent === null) {
      roots.push(node)
    } else {
      const parent = map.get(item.parent)
      if (parent) {
        parent.children = parent.children || []
        parent.children.push(node)
      }
    }
  })

  // Remove empty children arrays for leaf nodes
  map.forEach((node) => {
    if (node.children?.length === 0) {
      delete node.children
    }
  })

  return roots
}

export function FileTree({ data, onSelect }: FileTreeProps) {
  const treeData = useMemo(() => buildTree(data), [data])

  return (
    <Tree<TreeNode>
      data={treeData}
      idAccessor="id"
      openByDefault={false}
      rowHeight={28}
      indent={12}
      overscanCount={5}
      onSelect={(nodes) => {
        const selected = nodes[0]?.data ?? null
        onSelect?.(selected)
      }}
    >
      {FileNode}
    </Tree>
  )
}
