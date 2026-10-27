import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import { FolderSearch, StarOff, Folder, X } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { FileNameLabel, FloatingMenu, MenuItem, useToast } from '@renderer/shared/components'
import { useTabStore } from '@renderer/features/editor/stores/tabStore'
import type { FileNode } from '../types'
import { useFavoritesStore } from '../stores/favoritesStore'
import { useDragStore } from '../stores/dragStore'
import { useFolderAppearanceStore } from '../stores/folderAppearanceStore'
import { useSearchableFiles, useWorkspaceStore } from '../stores/workspaceStore'
import { FOLDER_ICON_MAP, getFolderIconColorValue } from '../utils/folderAppearance'
import { getTreeIndex } from '../utils/treeIndex'
import { revealInTree } from '../utils/revealInTree'
import { TREE_ROW_HEIGHT } from '../utils/unifiedScroll'

// Same threshold the tree's drag uses before a press becomes a drag.
const DRAG_THRESHOLD_PX = 5

/**
 * Favorites that still exist in the workspace, in display order. Missing
 * targets stay saved (they may come back) but are not listed.
 */
export function useVisibleFavorites(): FileNode[] {
  const items = useFavoritesStore((s) => s.items)
  const workspacePath = useFavoritesStore((s) => s.workspacePath)
  const files = useSearchableFiles()
  return useMemo(() => {
    if (!workspacePath) return []
    const index = getTreeIndex(files)
    return items
      .map((relative) => index.get(`${workspacePath}/${relative}`))
      .filter((node): node is FileNode => node !== undefined)
  }, [items, workspacePath, files])
}

function parentNameOf(node: FileNode): string {
  return node.parent ? (node.parent.split('/').pop() ?? '') : ''
}

interface FavoriteRowProps {
  node: FileNode
  isActive: boolean
  isDragging: boolean
  rootPath: string
  onContextMenu: (e: React.MouseEvent, node: FileNode) => void
  onPointerDown: (e: React.PointerEvent, node: FileNode) => void
  /** True right after a drag ends, so the release does not also open the row. */
  consumeDragClick: () => boolean
  onRemove: (node: FileNode) => void
}

function FavoriteRow({
  node,
  isActive,
  isDragging,
  rootPath,
  onContextMenu,
  onPointerDown,
  consumeDragClick,
  onRemove
}: FavoriteRowProps): ReactElement {
  const { showToast } = useToast()
  const setFileOpenIntent = useWorkspaceStore((s) => s.setFileOpenIntent)
  const isDatabase = node.isDatabase === true
  const isFolder = node.isDir && !isDatabase
  const appearance = useFolderAppearanceStore((s) => (isFolder ? s.getAppearance(node.id) : null))
  const CustomIcon = appearance ? FOLDER_ICON_MAP[appearance.icon] : null

  const open = useCallback(
    (mode: 'preview' | 'pin') => {
      if (isFolder) {
        const error = revealInTree(node.id)
        if (error) showToast(error, 'info')
        return
      }
      setFileOpenIntent({
        fileId: node.id,
        fileName: node.name,
        parentName: parentNameOf(node),
        mode,
        kind: isDatabase ? 'database' : 'file'
      })
    },
    [isFolder, isDatabase, node, setFileOpenIntent, showToast]
  )

  return (
    <div
      role="button"
      tabIndex={0}
      title={node.id.slice(rootPath.length + 1)}
      className={cn(
        'group flex items-center h-7 pl-2 pr-1 rounded-md cursor-pointer select-none text-sm transition-colors',
        isDragging && 'opacity-50',
        isActive ? 'bg-maek-red/10 text-maek-red' : 'text-neutral-ink hover:bg-surface-overlay'
      )}
      onPointerDown={(e) => onPointerDown(e, node)}
      onClick={() => {
        if (!consumeDragClick()) open('preview')
      }}
      onDoubleClick={() => {
        if (!consumeDragClick()) open('pin')
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') open('pin')
      }}
      onContextMenu={(e) => onContextMenu(e, node)}
    >
      <span className="w-4 h-4 flex items-center justify-center shrink-0">
        {isFolder &&
          (CustomIcon ? (
            <CustomIcon
              className="w-3.5 h-3.5"
              style={{ color: getFolderIconColorValue(appearance!.iconColor) }}
            />
          ) : (
            <Folder className="w-3.5 h-3.5 text-muted-text" />
          ))}
      </span>
      {isDatabase ? (
        <FileNameLabel fileName={node.name} typeLabel="Database" className="ml-1 flex-1" />
      ) : isFolder ? (
        <span className="truncate ml-1 flex-1">{node.name}</span>
      ) : (
        <FileNameLabel fileName={node.name} className="ml-1 flex-1" />
      )}
      {/* Hover action: remove without opening the context menu */}
      <button
        type="button"
        aria-label="Remove from Favorites"
        title="Remove from Favorites"
        className="ml-1 w-5 h-5 shrink-0 flex items-center justify-center rounded text-muted-text opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-neutral-ink hover:bg-surface-overlay transition-opacity"
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          onRemove(node)
        }}
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  )
}

interface FavoritesListProps {
  favorites: FileNode[]
  rootPath: string
}

/** Rows of the Favorites section; the sticky header is rendered by Explorer. */
export function FavoritesList({ favorites, rootPath }: FavoritesListProps): ReactElement {
  const { showToast } = useToast()
  const activeTabId = useTabStore((s) => s.activeTabId)
  const [menu, setMenu] = useState<{ x: number; y: number; node: FileNode } | null>(null)

  const handleContextMenu = useCallback((e: React.MouseEvent, node: FileNode) => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ x: e.clientX, y: e.clientY, node })
  }, [])

  const handleShowInFiles = useCallback(
    (node: FileNode) => {
      const error = revealInTree(node.id)
      if (error) showToast(error, 'info')
    },
    [showToast]
  )

  const handleRemove = useCallback(
    async (node: FileNode) => {
      const ok = await useFavoritesStore.getState().remove(node.id)
      if (!ok) showToast('Failed to update favorites', 'error')
    },
    [showToast]
  )

  // Drag to reorder: rows stay in place while a red line marks the slot the
  // dragged favorite will land in (like the tree, the dragged row dims).
  const rowsRef = useRef<HTMLDivElement>(null)
  const pressRef = useRef<{ id: string; x: number; y: number; pointerId: number } | null>(null)
  const suppressClickRef = useRef(false)
  const [drag, setDrag] = useState<{ id: string; slot: number } | null>(null)
  const dragRef = useRef(drag)
  dragRef.current = drag
  const favoritesRef = useRef(favorites)
  favoritesRef.current = favorites

  const slotAt = useCallback((clientY: number): number => {
    const rows = rowsRef.current
    if (!rows) return 0
    const y = clientY - rows.getBoundingClientRect().top
    return Math.max(0, Math.min(favoritesRef.current.length, Math.round(y / TREE_ROW_HEIGHT)))
  }, [])

  const consumeDragClick = useCallback((): boolean => {
    if (!suppressClickRef.current) return false
    suppressClickRef.current = false
    return true
  }, [])

  const handlePointerDown = useCallback((e: React.PointerEvent, node: FileNode) => {
    if (e.button !== 0) return
    suppressClickRef.current = false
    pressRef.current = { id: node.id, x: e.clientX, y: e.clientY, pointerId: e.pointerId }
  }, [])

  useEffect(() => {
    const finish = (commit: boolean): void => {
      const current = dragRef.current
      pressRef.current = null
      if (!current) return
      setDrag(null)
      suppressClickRef.current = true
      // A plain release clears the flag on the next click; a cancelled drag has none.
      setTimeout(() => (suppressClickRef.current = false), 0)
      if (!commit) return
      const list = favoritesRef.current
      const from = list.findIndex((node) => node.id === current.id)
      if (from === -1 || current.slot === from || current.slot === from + 1) return
      const before = list[current.slot]?.id ?? null
      void useFavoritesStore
        .getState()
        .move(current.id, before)
        .then((ok) => {
          if (!ok) showToast('Failed to update favorites', 'error')
        })
    }
    const onMove = (e: PointerEvent): void => {
      const press = pressRef.current
      if (!press || press.pointerId !== e.pointerId) return
      if (!dragRef.current) {
        if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < DRAG_THRESHOLD_PX) return
      }
      const slot = slotAt(e.clientY)
      if (dragRef.current?.slot !== slot) setDrag({ id: press.id, slot })
    }
    const onUp = (e: PointerEvent): void => {
      if (pressRef.current?.pointerId === e.pointerId) finish(true)
    }
    const onCancel = (): void => finish(false)
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && dragRef.current) finish(false)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey)
    }
  }, [slotAt, showToast])

  // Dropping tree items here adds them as favorites at the marked slot. The
  // tree drag is a react-dnd HTML5 drag: its window dragover handler marks any
  // spot outside the tree as "no drop". dragover still reaches it (so the drag
  // preview keeps following the pointer), and a window listener added after it
  // at drag start re-allows the drop while the pointer is over Favorites.
  const zoneRef = useRef<HTMLDivElement>(null)
  const [treeDropSlot, setTreeDropSlot] = useState<number | null>(null)
  const isTreeDrag = (): boolean => useDragStore.getState().isDragging

  const clearTreeDrop = useCallback((): void => {
    setTreeDropSlot(null)
    useDragStore.getState().setOverFavorites(false)
  }, [])

  const handleTreeDragOver = useCallback(
    (e: React.DragEvent): void => {
      if (!isTreeDrag()) return
      e.preventDefault()
      const slot = slotAt(e.clientY)
      setTreeDropSlot((current) => (current === slot ? current : slot))
      if (!useDragStore.getState().isOverFavorites) useDragStore.getState().setOverFavorites(true)
    },
    [slotAt]
  )

  const handleTreeDragLeave = useCallback(
    (e: React.DragEvent): void => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
      clearTreeDrop()
    },
    [clearTreeDrop]
  )

  const handleTreeDrop = useCallback(
    (e: React.DragEvent): void => {
      if (!isTreeDrag()) return
      e.preventDefault()
      e.stopPropagation()
      const ids = useDragStore.getState().dragIds
      const slot = slotAt(e.clientY)
      clearTreeDrop()
      if (ids.length === 0) return
      const before = favoritesRef.current[slot]?.id ?? null
      void useFavoritesStore
        .getState()
        .insert(ids, before)
        .then((ok) => {
          if (!ok) showToast('Failed to update favorites', 'error')
        })
    },
    [slotAt, clearTreeDrop, showToast]
  )

  // A tree drag that ends anywhere else clears the marker.
  const isDraggingTree = useDragStore((s) => s.isDragging)
  useEffect(() => {
    if (!isDraggingTree) {
      clearTreeDrop()
      return
    }
    const allowDrop = (e: DragEvent): void => {
      if (!(e.target instanceof Node) || !zoneRef.current?.contains(e.target)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'link'
    }
    window.addEventListener('dragover', allowDrop)
    return () => window.removeEventListener('dragover', allowDrop)
  }, [isDraggingTree, clearTreeDrop])

  const markerSlot = drag?.slot ?? treeDropSlot

  return (
    <div
      ref={zoneRef}
      className="px-2 pb-2"
      onDragEnter={handleTreeDragOver}
      onDragOver={handleTreeDragOver}
      onDragLeave={handleTreeDragLeave}
      onDrop={handleTreeDrop}
    >
      {favorites.length === 0 && (
        <div
          className={cn(
            'h-7 px-2 flex items-center rounded-md border border-dashed text-sm text-muted-text',
            treeDropSlot !== null
              ? 'border-maek-red/50 bg-maek-red/5'
              : 'border-[var(--color-border-subtle)]'
          )}
        >
          Drop here to add to Favorites
        </div>
      )}
      <div ref={rowsRef} className={cn('relative', drag && 'cursor-grabbing')}>
        {favorites.map((node) => (
          <FavoriteRow
            key={node.id}
            node={node}
            isActive={activeTabId === node.id}
            isDragging={drag?.id === node.id}
            rootPath={rootPath}
            onContextMenu={handleContextMenu}
            onPointerDown={handlePointerDown}
            consumeDragClick={consumeDragClick}
            onRemove={(target) => void handleRemove(target)}
          />
        ))}
        {markerSlot !== null && favorites.length > 0 && (
          <div
            aria-hidden
            className="absolute left-2 right-2 h-0.5 -translate-y-1/2 rounded-full bg-maek-red pointer-events-none"
            style={{ top: markerSlot * TREE_ROW_HEIGHT }}
          />
        )}
      </div>

      {menu && (
        <FloatingMenu
          isOpen={true}
          position={{ x: menu.x, y: menu.y }}
          onClose={() => setMenu(null)}
          offset={0}
        >
          <MenuItem
            icon={<FolderSearch className="w-3.5 h-3.5" />}
            label="Show in Files"
            onClick={() => {
              handleShowInFiles(menu.node)
              setMenu(null)
            }}
          />
          <MenuItem
            icon={<StarOff className="w-3.5 h-3.5" />}
            label="Remove from Favorites"
            onClick={() => {
              void handleRemove(menu.node)
              setMenu(null)
            }}
          />
        </FloatingMenu>
      )}
    </div>
  )
}
