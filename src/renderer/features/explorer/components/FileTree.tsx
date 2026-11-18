import { getTreeDndManager } from '../utils/treeDndManager'
import { pickNextFocus } from '../utils/nextFocus'
import { getTreeIndex } from '../utils/treeIndex'
import {
  useMemo,
  useCallback,
  useRef,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactElement
} from 'react'
import {
  Tree,
  type TreeApi,
  type MoveHandler,
  type RenameHandler,
  type DeleteHandler,
  type NodeApi
} from 'react-arborist'
import { AutoSizer } from 'react-virtualized-auto-sizer'
import { useToast } from '@renderer/shared/components'
import { FileNode } from './FileNode'
import { FolderHighlight } from './FolderHighlight'
import { ExplorerContextMenu, type ContextMenuActionId } from './context-menu'
import type { FolderAppearance } from '@shared/types'
import type { DatabaseViewType } from '@shared/types'
import { useMoveFile } from '../hooks/useMoveFile'
import { useExternalDrop } from '../hooks/useExternalDrop'
import { useFileOperations } from '../hooks/useFileOperations'
import { useExplorerShortcuts } from '../hooks/useExplorerShortcuts'
import { useDatabaseOperations } from '../hooks/useDatabaseOperations'
import { useRequestTrash } from '../hooks/useRequestTrash'
import { useTrashConfirmStore } from '../stores/trashConfirmStore'
import { TrashConfirmDialog } from './TrashConfirmDialog'
import { useWorkspaceStore } from '../stores/workspaceStore'
import { useContextMenuStore } from '../stores/contextMenuStore'
import { useClipboardStore } from '../stores/clipboardStore'
import { useBrowseAsFolderStore } from '../stores/browseAsFolderStore'
import { useFolderAppearanceStore } from '../stores/folderAppearanceStore'
import { useWatchScopeStore } from '../stores/watchScopeStore'
import { useFavoritesStore, useIsFavorite } from '../stores/favoritesStore'
import type { UnifiedTreeScroll } from '../hooks/useUnifiedSidebarScroll'
import { join } from '../../../lib/pathUtils'
import type { FileNode as FileNodeType } from '../types'
import {
  isWorkspaceSettingsPath,
  WORKSPACE_SETTINGS_MANAGED_MESSAGE
} from '../utils/workspaceSettings'

// Extended type for nested tree structure
interface TreeNode extends FileNodeType {
  children?: TreeNode[]
}

interface FileTreeProps {
  data: FileNodeType[]
  rootPath: string
  onSelect?: (node: FileNodeType | null) => void
  /** Geometry and wiring for the sidebar's shared scroller. */
  scroll: UnifiedTreeScroll
}

// Preserve unaffected branches across structural batches.
function buildTree(flatData: FileNodeType[], previous: TreeNode[]): TreeNode[] {
  const old = new Map<string, TreeNode>()
  const collect = (nodes: TreeNode[]): void => {
    for (const node of nodes) {
      old.set(node.id, node)
      if (node.children) collect(node.children)
    }
  }
  collect(previous)
  const children = new Map<string | null, FileNodeType[]>()
  for (const file of flatData) {
    const siblings = children.get(file.parent) ?? []
    siblings.push(file)
    children.set(file.parent, siblings)
  }
  const build = (file: FileNodeType): TreeNode => {
    const leaf = !file.isDir || (file.isDatabase === true && !file.browseAsFolder)
    const nested = leaf ? undefined : (children.get(file.id) ?? []).map(build)
    const existing = old.get(file.id)
    const sameChildren =
      existing?.children === nested ||
      (existing?.children &&
        nested &&
        existing.children.length === nested.length &&
        existing.children.every((node, index) => node === nested[index]))
    if (
      existing &&
      sameChildren &&
      Object.keys(file).every(
        (key) => existing[key as keyof FileNodeType] === file[key as keyof FileNodeType]
      )
    )
      return existing
    return { ...file, ...(nested ? { children: nested } : {}) }
  }
  const roots = (children.get(null) ?? []).map(build)
  return roots.length === previous.length && roots.every((node, index) => node === previous[index])
    ? previous
    : roots
}

// How long a created node may take to reach the tree before inline edit gives up.
const PENDING_EDIT_TIMEOUT_MS = 3000

// Folder highlight replaces the line cursor (see FolderHighlight).
const renderNoCursor = (): null => null

export function FileTree({ data, rootPath, onSelect, scroll }: FileTreeProps): ReactElement {
  const previousTree = useRef<TreeNode[]>([])
  const treeData = useMemo(() => {
    const next = buildTree(data, previousTree.current)
    previousTree.current = next
    return next
  }, [data])
  const { showToast } = useToast()
  const { moveFiles } = useMoveFile()
  const {
    duplicateFiles,
    copyItemsToClipboard,
    pasteFile,
    renameFile,
    createNewFileInContext,
    createNewFolderInContext
  } = useFileOperations()
  const { createDatabase, renameDatabase } = useDatabaseOperations()
  const requestTrash = useRequestTrash()
  const databases = useWorkspaceStore((s) => s.databases)
  const onToggleWatchScope = useWatchScopeStore((s) => s.onToggle)
  // Opening a folder the scan left unread reads it.
  const handleToggle = useCallback(
    (id: string) => {
      onToggleWatchScope(id)
      const workspace = useWorkspaceStore.getState()
      if (getTreeIndex(workspace.rawFiles).get(id)?.deferred) void workspace.loadDeferredFolder(id)
    },
    [onToggleWatchScope]
  )
  const treeRef = useRef<TreeApi<TreeNode> | null>(null)
  const [treeApi, setTreeApi] = useState<TreeApi<TreeNode> | null>(null)
  const [scrollContainer, setScrollContainer] = useState<HTMLElement | null>(null)
  const rootMissing = useWorkspaceStore((s) => s.rootStatus === 'missing')
  const previousData = useRef(data)
  const focusRecovery = useRef<{ ids: string[]; focused: string } | null>(null)
  if (previousData.current !== data) {
    const tree = treeRef.current
    const focused = tree?.focusedNode?.id
    const treeElement = tree?.listEl.current?.closest('[role="tree"]')
    if (tree && focused && treeElement?.contains(document.activeElement)) {
      focusRecovery.current = { ids: tree.visibleNodes.map((node) => node.id), focused }
    }
    previousData.current = data
  }
  useLayoutEffect(() => {
    const previous = focusRecovery.current
    focusRecovery.current = null
    const tree = treeRef.current
    if (!previous || !tree || data.some((node) => node.id === previous.focused)) return
    const next = pickNextFocus(
      previous.ids,
      new Set(tree.visibleNodes.map((node) => node.id)),
      previous.focused
    )
    if (next) tree.focus(next)
  }, [data])

  // Capture both the TreeApi and its internal scroll container in the ref
  // callback. Children's DOM refs commit before the parent's imperative handle,
  // so by the time this fires, tree.listEl.current is already populated by
  // react-window's FixedSizeList outerRef.
  const { attachList, revealRow } = scroll
  const handleTreeRef = useCallback(
    (tree: TreeApi<TreeNode> | null | undefined): void => {
      const nextTree = tree ?? null
      const listEl = nextTree?.listEl.current ?? null
      treeRef.current = nextTree
      setTreeApi(nextTree)
      setScrollContainer(listEl)
      attachList(listEl)
    },
    [attachList]
  )

  // Keyboard shortcuts
  useExplorerShortcuts(treeRef)

  // External file drop (Finder → tree)
  const externalDrop = useExternalDrop({ treeRef, rootPath })

  // Cross-feature: breadcrumb folder click → select & scroll in tree
  const focusNodeId = useWorkspaceStore((s) => s.focusNodeId)
  const setFocusNodeId = useWorkspaceStore((s) => s.setFocusNodeId)

  useEffect(() => {
    if (!focusNodeId || !treeApi) return

    let cancelled = false
    const tree = treeApi
    const targetNode = getTreeIndex(data).get(focusNodeId)
    if (!targetNode) {
      setFocusNodeId(null)
      return
    }

    // tree.get() only returns visible nodes, so we can't rely on it when the
    // target is buried inside collapsed folders. Use the id-based TreeApi
    // methods, which walk the full data tree via DFS.
    tree.openParents(focusNodeId)
    if (targetNode.isDir) {
      tree.open(focusNodeId)
    }

    const finish = (): void => {
      if (cancelled) return
      tree.select(focusNodeId)
      // The row may still sit below the fold of the shared sidebar scroller.
      const rowIndex = tree.get(focusNodeId)?.rowIndex
      if (rowIndex != null) revealRow(rowIndex)
      setFocusNodeId(null)
    }

    const scrollTask = tree.scrollTo(focusNodeId, 'center')

    if (scrollTask) {
      scrollTask.then(finish).catch(finish)
    } else {
      finish()
    }

    return () => {
      cancelled = true
    }
  }, [focusNodeId, setFocusNodeId, data, treeApi, revealRow])

  // Inline edit activation after file/folder creation
  const pendingEditNodeId = useWorkspaceStore((s) => s.pendingEditNodeId)
  const setPendingEditNodeId = useWorkspaceStore((s) => s.setPendingEditNodeId)

  useEffect(() => {
    if (!pendingEditNodeId || !treeApi) return
    // The created node is not in the data yet; this re-runs when it arrives.
    if (!getTreeIndex(data).has(pendingEditNodeId)) return

    let cancelled = false
    const tree = treeApi
    const id = pendingEditNodeId
    // tree.get() only sees visible rows, so a node inside a collapsed folder
    // is missed. scrollTo opens its parents and waits until the row exists.
    void tree.scrollTo(id)?.then(() => {
      if (cancelled) return
      setPendingEditNodeId(null)
      const node = tree.get(id)
      if (!node) return
      if (node.rowIndex != null) revealRow(node.rowIndex)
      requestAnimationFrame(() => node.edit())
    })

    return () => {
      cancelled = true
    }
  }, [pendingEditNodeId, setPendingEditNodeId, data, treeApi, revealRow])

  // A created node may never reach the tree. Don't leave the request behind,
  // since it blocks explorer undo/redo.
  useEffect(() => {
    if (!pendingEditNodeId) return
    const timer = setTimeout(() => {
      if (useWorkspaceStore.getState().pendingEditNodeId === pendingEditNodeId) {
        setPendingEditNodeId(null)
      }
    }, PENDING_EDIT_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [pendingEditNodeId, setPendingEditNodeId])

  // Handle drag-and-drop move
  // parentId comes directly from react-arborist (via patched compute-drop.js)
  const handleMove: MoveHandler<TreeNode> = useCallback(
    async ({ dragIds, parentId }) => {
      if (dragIds.length === 0) return

      const destDir = parentId ?? rootPath
      if (isWorkspaceSettingsPath(destDir, rootPath)) {
        showToast(WORKSPACE_SETTINGS_MANAGED_MESSAGE, 'info')
        return
      }

      // Prepare move items
      const moveItems = dragIds
        .map((id) => {
          const node = getTreeIndex(data).get(id)
          if (!node) return null
          if (isWorkspaceSettingsPath(node.id, rootPath)) return null

          // parentId: drop target folder ID (null = root)
          const destPath = join(destDir, node.name)

          // Skip if already in same location
          if (node.id === destPath) return null

          return { sourcePath: node.id, destPath }
        })
        .filter((item): item is { sourcePath: string; destPath: string } => item !== null)

      if (moveItems.length === 0) {
        const settingsDragId = dragIds.find((id) => isWorkspaceSettingsPath(id, rootPath))
        if (settingsDragId) {
          showToast(WORKSPACE_SETTINGS_MANAGED_MESSAGE, 'info')
        }
        return
      }

      await moveFiles(moveItems)
    },
    [data, moveFiles, rootPath, showToast]
  )

  // Handle inline rename. Database folders go through the dedicated rename flow that
  // keeps the SQLite registry and any open tabs in sync with the disk rename.
  const handleRename: RenameHandler<TreeNode> = useCallback(
    async ({ id, name, node }) => {
      if (isWorkspaceSettingsPath(id, rootPath)) {
        showToast(WORKSPACE_SETTINGS_MANAGED_MESSAGE, 'info')
        return
      }
      if (node.data.isDatabase) {
        const target = databases.find((d) => {
          const rel = d.folderPath.split('/').filter(Boolean).join('/')
          const abs = rel ? `${rootPath}/${rel}` : rootPath
          return abs === id
        })
        if (target) {
          await renameDatabase(target.id, name)
          return
        }
        // Fallback: registry doesn't know about this folder, treat as a regular rename.
      }
      await renameFile(id, name)
    },
    [renameFile, renameDatabase, databases, rootPath, showToast]
  )

  // Handle delete via react-arborist (Backspace in the tree): confirm first
  const handleDelete: DeleteHandler<TreeNode> = useCallback(
    ({ nodes }) => {
      requestTrash(nodes.map((node) => node.data))
    },
    [requestTrash]
  )

  // Context menu state
  const contextMenuIsOpen = useContextMenuStore((s) => s.isOpen)
  const contextMenuPosition = useContextMenuStore((s) => s.position)
  const contextMenuTarget = useContextMenuStore((s) => s.targetNode)
  const closeContextMenu = useContextMenuStore((s) => s.closeMenu)
  const copiedPath = useClipboardStore((s) => s.copiedPath)
  const copiedItemsLength = useClipboardStore((s) => s.copiedItems.length)
  const browsingIds = useBrowseAsFolderStore((s) => s.browsingIds)
  const contextMenuTargetIsFavorite = useIsFavorite(contextMenuTarget?.id)
  const contextMenuTargetAppearance = useFolderAppearanceStore((s) =>
    contextMenuTarget?.isDir && !contextMenuTarget.isDatabase
      ? s.getAppearance(contextMenuTarget.id)
      : null
  )

  // Context menu action dispatcher
  const handleContextMenuAction = useCallback(
    async (actionId: ContextMenuActionId) => {
      if (
        useWorkspaceStore.getState().rootStatus === 'missing' &&
        !['copy', 'reveal', 'openInNewWindow', 'browseAsFolder'].includes(actionId)
      )
        return
      const targetNode = useContextMenuStore.getState().targetNode

      // Root area context menu (null target)
      if (!targetNode) {
        switch (actionId) {
          case 'newFile':
            useWorkspaceStore.getState().setSelectedFile(null)
            await createNewFileInContext()
            break
          case 'newFolder':
            useWorkspaceStore.getState().setSelectedFile(null)
            await createNewFolderInContext()
            break
          case 'newDatabase':
            await createDatabase(rootPath)
            break
          case 'paste':
            await pasteFile(rootPath)
            break
        }
        return
      }

      if (
        isWorkspaceSettingsPath(targetNode.id, rootPath) &&
        actionId !== 'copy' &&
        actionId !== 'reveal' &&
        actionId !== 'openInNewWindow'
      ) {
        showToast(WORKSPACE_SETTINGS_MANAGED_MESSAGE, 'info')
        return
      }

      switch (actionId) {
        case 'openInNewWindow': {
          const result = await window.api.openPathInNewWindow({
            workspacePath: rootPath,
            targetPath: targetNode.id,
            targetKind: targetNode.isDir ? 'folder' : 'file'
          })
          if (!result.success) {
            showToast(result.error, 'error')
          }
          break
        }
        case 'reveal': {
          const result = await window.api.revealFile(targetNode.id)
          if (!result.success) showToast(result.error, 'error')
          break
        }
        case 'duplicate': {
          const selected = treeRef.current?.selectedNodes ?? []
          await duplicateFiles(
            selected.some((node) => node.id === targetNode.id)
              ? selected
                  .filter((node) => !isWorkspaceSettingsPath(node.id, rootPath))
                  .map((node) => node.id)
              : [targetNode.id]
          )
          break
        }
        case 'customizeFolder':
          break
        case 'toggleFavorite': {
          const ok = await useFavoritesStore.getState().toggle(targetNode.id)
          if (!ok) showToast('Failed to update favorites', 'error')
          break
        }
        case 'copy': {
          const selectedNodes = treeRef.current?.selectedNodes ?? []
          const shouldCopySelection = selectedNodes.some((node) => node.id === targetNode.id)
          const nodesToCopy = shouldCopySelection ? selectedNodes : []
          copyItemsToClipboard(
            nodesToCopy.length > 0
              ? nodesToCopy.map((node) => ({ path: node.id, isDir: node.data.isDir }))
              : [{ path: targetNode.id, isDir: targetNode.isDir }]
          )
          break
        }
        case 'paste': {
          // Database folders are treated as leaves — paste into their parent,
          // unless they are in browse-as-folder mode.
          const isTargetCollapsedFolder = targetNode.isDatabase === true
          const isBrowsing = targetNode.browseAsFolder === true
          const destDir =
            targetNode.isDir && (!isTargetCollapsedFolder || isBrowsing)
              ? targetNode.id
              : (targetNode.parent ?? rootPath)
          if (destDir) await pasteFile(destDir)
          break
        }
        case 'rename': {
          const treeNode = treeRef.current?.get(targetNode.id)
          if (treeNode) treeNode.edit()
          break
        }
        case 'delete': {
          // Act on the whole selection when the clicked row is part of it.
          const selectedNodes = treeRef.current?.selectedNodes ?? []
          const useSelection = selectedNodes.some((node) => node.id === targetNode.id)
          requestTrash(useSelection ? selectedNodes.map((node) => node.data) : [targetNode])
          break
        }
        case 'newFile': {
          useWorkspaceStore.getState().setSelectedFile(targetNode)
          await createNewFileInContext()
          break
        }
        case 'newFolder': {
          useWorkspaceStore.getState().setSelectedFile(targetNode)
          await createNewFolderInContext()
          break
        }
        case 'newDatabase': {
          // Create a new database inside the selected folder
          // (or alongside a file target, using its parent).
          const parentDir = targetNode.isDir ? targetNode.id : (targetNode.parent ?? rootPath)
          await createDatabase(parentDir)
          break
        }
        case 'browseAsFolder': {
          useBrowseAsFolderStore.getState().toggle(targetNode.id)
          useWorkspaceStore.getState().refreshVisibleFiles()
          break
        }
        case 'deleteDatabase': {
          const db = databases.find((d) => {
            const relative = d.folderPath.split('/').filter(Boolean).join('/')
            const abs = relative ? `${rootPath}/${relative}` : rootPath
            return abs === targetNode.id
          })
          if (!db) {
            showToast('Database record not found', 'error')
            break
          }
          // After confirmation: deletes the SQLite record, moves the folder
          // to trash, and clears any browse-as-folder state.
          useTrashConfirmStore
            .getState()
            .request([{ path: targetNode.id, name: targetNode.name, databaseId: db.id }])
          break
        }
      }
    },
    [
      duplicateFiles,
      copyItemsToClipboard,
      pasteFile,
      requestTrash,
      createNewFileInContext,
      createNewFolderInContext,
      createDatabase,
      databases,
      rootPath,
      showToast
    ]
  )

  const handleCreateDatabase = useCallback(
    async (viewType: DatabaseViewType) => {
      const targetNode = useContextMenuStore.getState().targetNode
      if (!targetNode) {
        await createDatabase(rootPath, viewType)
      } else {
        const parentDir = targetNode.isDir ? targetNode.id : (targetNode.parent ?? rootPath)
        await createDatabase(parentDir, viewType)
      }
    },
    [createDatabase, rootPath]
  )

  const handleSaveFolderAppearance = useCallback(
    async (appearance: FolderAppearance): Promise<boolean> => {
      const targetNode = useContextMenuStore.getState().targetNode
      if (!targetNode?.isDir || targetNode.isDatabase) return false
      const ok = await useFolderAppearanceStore.getState().setAppearance(targetNode.id, appearance)
      if (!ok) showToast('Failed to save folder customization', 'error')
      return ok
    },
    [showToast]
  )

  const handleResetFolderAppearance = useCallback(async (): Promise<boolean> => {
    const targetNode = useContextMenuStore.getState().targetNode
    if (!targetNode?.isDir || targetNode.isDatabase) return false
    const ok = await useFolderAppearanceStore.getState().resetAppearance(targetNode.id)
    if (!ok) showToast('Failed to reset folder customization', 'error')
    return ok
  }, [showToast])

  // Root area context menu handler (empty space right-click)
  const openMenu = useContextMenuStore((s) => s.openMenu)
  const handleRootContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      useWorkspaceStore.getState().setSelectedFile(null)
      openMenu({ x: e.clientX, y: e.clientY }, null)
    },
    [openMenu]
  )

  // Deselect all nodes when clicking empty space (not on a file node)
  // This ensures Cmd+V pastes to root when no node is selected
  const handleRootClick = useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement
    if (!target.closest('[data-file-node]')) {
      treeRef.current?.deselectAll()
      useWorkspaceStore.getState().setSelectedFile(null)
    }
  }, [])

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
      if (dragNodes.some((dragNode) => isWorkspaceSettingsPath(dragNode.id, rootPath))) {
        return true
      }

      if (!parentNode || parentNode.id === ROOT_ID) {
        return false
      }

      if (isWorkspaceSettingsPath(parentNode.id, rootPath)) return true

      // Cannot drop on a file (only folders)
      if (!parentNode.data.isDir) return true

      // Cannot drop into a database folder (unless browsing as folder)
      if (parentNode.data.isDatabase && !parentNode.data.browseAsFolder) {
        return true
      }

      // Cannot drop folder into itself or its descendants
      const dragNode = dragNodes[0]
      if (dragNode?.data.isDir) {
        if (parentNode.id.startsWith(dragNode.id + '/')) return true
      }

      return false
    },
    [rootPath]
  )

  const handleDisableDrag = useCallback(
    (node: TreeNode): boolean => isWorkspaceSettingsPath(node.id, rootPath),
    [rootPath]
  )

  // Stable identities keep geometry-only renders (AutoSizer width/height) from
  // looking like prop changes to react-arborist.
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect
  const handleSelect = useCallback((nodes: NodeApi<TreeNode>[]): void => {
    onSelectRef.current?.(nodes[0]?.data ?? null)
  }, [])

  const handleDisableEdit = useCallback(
    (node: TreeNode): boolean => isWorkspaceSettingsPath(node.id, rootPath),
    [rootPath]
  )

  return (
    <div
      ref={scroll.sectionRef}
      className="relative flex-1"
      style={{ minHeight: scroll.contentHeight }}
      onClick={handleRootClick}
      onContextMenu={handleRootContextMenu}
      onDragEnter={externalDrop.onDragEnter}
      onDragOver={externalDrop.onDragOver}
      onDragLeave={externalDrop.onDragLeave}
      onDrop={externalDrop.onDrop}
    >
      {/* Sticky, viewport-sized window holding the virtual tree. The section
          around it is the tree's full logical height, so the shared sidebar
          scroller scrolls through it while the window stays pinned. */}
      <div className="sticky" style={{ top: scroll.stickyTop, height: scroll.viewportHeight }}>
        <AutoSizer
          renderProp={({ height, width }) => {
            // AutoSizer may return undefined during initial render
            if (!height || !width) return null

            return (
              <div className="relative" style={{ height, width }}>
                {/* Folder drop zone highlight overlay (portaled into the scroll container) */}
                <FolderHighlight container={scrollContainer} />

                <Tree<TreeNode>
                  dndManager={getTreeDndManager()}
                  ref={handleTreeRef}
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
                  onRename={handleRename}
                  onDelete={handleDelete}
                  onToggle={handleToggle}
                  disableDrag={rootMissing || handleDisableDrag}
                  disableEdit={rootMissing || handleDisableEdit}
                  disableDrop={rootMissing || handleDisableDrop}
                  renderCursor={renderNoCursor}
                  className="unified-tree-scroll"
                  rowClassName="!outline-none !border-none"
                  onSelect={handleSelect}
                >
                  {FileNode}
                </Tree>
              </div>
            )
          }}
        />
      </div>

      {/* Context menu */}
      {contextMenuIsOpen && contextMenuTarget && (
        <ExplorerContextMenu
          position={contextMenuPosition}
          isDir={contextMenuTarget.isDir}
          isDatabase={contextMenuTarget.isDatabase === true}
          isBrowsingAsFolder={
            contextMenuTarget.isDatabase === true && browsingIds.has(contextMenuTarget.id)
          }
          isFavorite={contextMenuTargetIsFavorite}
          hasCopied={copiedItemsLength > 0 || copiedPath !== null}
          folderName={
            contextMenuTarget.isDir && !contextMenuTarget.isDatabase
              ? contextMenuTarget.name
              : undefined
          }
          folderAppearance={contextMenuTargetAppearance}
          onAction={handleContextMenuAction}
          onCreateDatabase={handleCreateDatabase}
          onSaveFolderAppearance={handleSaveFolderAppearance}
          onResetFolderAppearance={handleResetFolderAppearance}
          onClose={closeContextMenu}
        />
      )}

      {/* Root area context menu (empty space) */}
      {contextMenuIsOpen && !contextMenuTarget && (
        <ExplorerContextMenu
          position={contextMenuPosition}
          isDir={true}
          isRoot={true}
          hasCopied={copiedItemsLength > 0 || copiedPath !== null}
          onAction={handleContextMenuAction}
          onCreateDatabase={handleCreateDatabase}
          onClose={closeContextMenu}
        />
      )}

      <TrashConfirmDialog />
    </div>
  )
}
