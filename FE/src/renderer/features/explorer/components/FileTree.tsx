import { useMemo, useCallback, useRef, useEffect, type ReactElement } from 'react'
import { Tree, type TreeApi, type MoveHandler, type NodeApi } from 'react-arborist'
import { AutoSizer } from 'react-virtualized-auto-sizer'
import { FileNode } from './FileNode'
import { FolderHighlight } from './FolderHighlight'
import { useMoveFile } from '../hooks/useMoveFile'
import { useWorkspaceStore } from '../stores/workspaceStore'
import { join } from '../../../lib/pathUtils'
import type { FileNode as FileNodeType } from '../types'

// Extended type for nested tree structure
interface TreeNode extends FileNodeType {
  children?: TreeNode[]
}

interface FileTreeProps {
  data: FileNodeType[]
  rootPath: string
  onSelect?: (node: FileNodeType | null) => void
}

// Find node by ID in flat data
function findNodeById(flatData: FileNodeType[], id: string): FileNodeType | undefined {
  return flatData.find((node) => node.id === id)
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

export function FileTree({ data, rootPath, onSelect }: FileTreeProps): ReactElement {
  const treeData = useMemo(() => buildTree(data), [data])
  const { moveFiles } = useMoveFile()
  const treeRef = useRef<TreeApi<TreeNode>>(null)

  // Cross-feature: breadcrumb folder click → select & scroll in tree
  const focusNodeId = useWorkspaceStore((s) => s.focusNodeId)
  const setFocusNodeId = useWorkspaceStore((s) => s.setFocusNodeId)

  useEffect(() => {
    if (!focusNodeId || !treeRef.current) return

    const node = treeRef.current.get(focusNodeId)
    if (node) {
      node.openParents()
      node.open()
      treeRef.current.select(focusNodeId)
      treeRef.current.scrollTo(focusNodeId)
    }

    setFocusNodeId(null)
  }, [focusNodeId, setFocusNodeId])

  // Handle drag-and-drop move
  // parentId comes directly from react-arborist (via patched compute-drop.js)
  const handleMove: MoveHandler<TreeNode> = useCallback(
    async ({ dragIds, parentId }) => {
      console.log('[FileTree] onMove:', { dragIds, parentId, rootPath })

      if (dragIds.length === 0) return

      // Prepare move items
      const moveItems = dragIds
        .map((id) => {
          const node = findNodeById(data, id)
          if (!node) return null

          // parentId: drop target folder ID (null = root)
          const destDir = parentId ?? rootPath
          const destPath = join(destDir, node.name)

          // Skip if already in same location
          if (node.id === destPath) return null

          return { sourcePath: node.id, destPath }
        })
        .filter((item): item is { sourcePath: string; destPath: string } => item !== null)

      if (moveItems.length === 0) {
        console.log('[FileTree] No items to move (same location)')
        return
      }

      console.log('[FileTree] Moving:', moveItems)
      await moveFiles(moveItems)
    },
    [data, moveFiles, rootPath]
  )

  // react-arborist internal root ID
  const ROOT_ID = '__REACT_ARBORIST_INTERNAL_ROOT__'

  // Disable drop on files (only folders can be drop targets)
  const handleDisableDrop = useCallback(
    ({
      parentNode,
      dragNodes
    }: {
      parentNode: NodeApi<TreeNode> | null
      dragNodes: NodeApi<TreeNode>[]
    }): boolean => {
      // Allow drop to root (parentNode is null or ROOT_ID node)
      if (!parentNode || parentNode.id === ROOT_ID) {
        return false
      }

      // Cannot drop on a file (only folders)
      if (!parentNode.data.isDir) return true

      // Cannot drop folder into itself or its descendants
      const dragNode = dragNodes[0]
      if (dragNode?.data.isDir) {
        if (parentNode.id.startsWith(dragNode.id + '/')) return true
      }

      return false
    },
    []
  )

  return (
    <AutoSizer
      renderProp={({ height, width }) => {
        // AutoSizer may return undefined during initial render
        if (!height || !width) return null

        return (
          <div className="relative" style={{ height, width }}>
            {/* Folder drop zone highlight overlay */}
            <FolderHighlight />

            <Tree<TreeNode>
              ref={treeRef}
              data={treeData}
              idAccessor="id"
              openByDefault={false}
              width={width}
              height={height}
              rowHeight={28}
              indent={12}
              overscanCount={5}
              paddingBottom={100}
              selection="multi"
              onMove={handleMove}
              disableDrop={handleDisableDrop}
              renderCursor={() => null}
              rowClassName="!outline-none !border-none"
              onSelect={(nodes) => {
                const selected = nodes[0]?.data ?? null
                onSelect?.(selected)
              }}
            >
              {FileNode}
            </Tree>
          </div>
        )
      }}
    />
  )
}
