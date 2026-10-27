// Drag Store - Zustand store for drag-and-drop state management
// Tracks drop target info for folder highlighting

import { create } from 'zustand'

export interface DropTarget {
  id: string | null // Drop target folder ID (null = root)
  setterNodeId: string // Node ID that set this dropTarget (used for clearing)
  isOpen: boolean // Folder open state
  rowIndex: number // Folder row index (relative to visibleNodes)
  descendantCount: number // Visible descendant count of open folder
  level: number // Folder depth level
}

interface DragState {
  // Container left offset (for FolderHighlight positioning)
  containerLeft: number
  // Whether an internal drag operation is in progress
  isDragging: boolean
  // Ids of the tree nodes being dragged (internal drags only)
  dragIds: string[]
  // True while an internal drag hovers the Favorites section (not a tree drop)
  isOverFavorites: boolean
  // Whether an external file drag (e.g. from Finder) is in progress
  isExternalDrag: boolean
  // Current drop target folder info
  dropTarget: DropTarget | null

  // Actions
  setContainerLeft: (left: number) => void
  setDragging: (dragging: boolean, dragIds?: string[]) => void
  setOverFavorites: (over: boolean) => void
  setExternalDrag: (dragging: boolean) => void
  setDropTarget: (target: DropTarget | null) => void
  reset: () => void
}

export const useDragStore = create<DragState>()((set) => ({
  // Initial state
  containerLeft: 0,
  isDragging: false,
  dragIds: [],
  isOverFavorites: false,
  isExternalDrag: false,
  dropTarget: null,

  setContainerLeft: (left) => set({ containerLeft: left }),
  setDragging: (dragging, dragIds = []) =>
    set((state) => {
      const ids = dragging ? dragIds : []
      const sameIds =
        ids.length === state.dragIds.length && ids.every((id, i) => id === state.dragIds[i])
      if (state.isDragging === dragging && sameIds) return state
      return {
        isDragging: dragging,
        dragIds: sameIds ? state.dragIds : ids,
        isOverFavorites: dragging ? state.isOverFavorites : false
      }
    }),
  setOverFavorites: (over) => set({ isOverFavorites: over }),
  setExternalDrag: (dragging) => set({ isExternalDrag: dragging }),
  setDropTarget: (target) => set({ dropTarget: target }),
  reset: () =>
    set({
      containerLeft: 0,
      isDragging: false,
      dragIds: [],
      isOverFavorites: false,
      isExternalDrag: false,
      dropTarget: null
    })
}))

// Selector hooks
export const useContainerLeft = (): number => useDragStore((s) => s.containerLeft)
export const useIsDragging = (): boolean => useDragStore((s) => s.isDragging)
export const useIsOverFavorites = (): boolean => useDragStore((s) => s.isOverFavorites)
export const useIsExternalDrag = (): boolean => useDragStore((s) => s.isExternalDrag)
export const useDropTarget = (): DropTarget | null => useDragStore((s) => s.dropTarget)
