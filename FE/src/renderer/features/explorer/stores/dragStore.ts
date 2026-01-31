// Drag Store - Zustand store for drag-and-drop state management
// Tracks drop target info for folder highlighting

import { create } from 'zustand'

export interface DropTarget {
  id: string | null // 드롭 대상 폴더 ID (null = root)
  setterNodeId: string // 이 dropTarget을 설정한 노드의 ID (clearing에 사용)
  isOpen: boolean // 폴더 열림 상태
  rowIndex: number // 폴더의 행 인덱스 (visibleNodes 기준)
  descendantCount: number // 열린 폴더의 visible 자식 수
  level: number // 폴더의 깊이 레벨
}

interface DragState {
  // Container left offset (for FolderHighlight positioning)
  containerLeft: number
  // Whether a drag operation is in progress
  isDragging: boolean
  // Current drop target folder info
  dropTarget: DropTarget | null

  // Actions
  setContainerLeft: (left: number) => void
  setDragging: (dragging: boolean) => void
  setDropTarget: (target: DropTarget | null) => void
  reset: () => void
}

export const useDragStore = create<DragState>()((set) => ({
  // Initial state
  containerLeft: 0,
  isDragging: false,
  dropTarget: null,

  setContainerLeft: (left) => set({ containerLeft: left }),
  setDragging: (dragging) => set({ isDragging: dragging }),
  setDropTarget: (target) => set({ dropTarget: target }),
  reset: () => set({ containerLeft: 0, isDragging: false, dropTarget: null })
}))

// Selector hooks
export const useContainerLeft = (): number => useDragStore((s) => s.containerLeft)
export const useIsDragging = (): boolean => useDragStore((s) => s.isDragging)
export const useDropTarget = (): DropTarget | null => useDragStore((s) => s.dropTarget)
