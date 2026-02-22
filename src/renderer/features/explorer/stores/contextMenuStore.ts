// Context Menu Store - Manages right-click context menu state for explorer

import { create } from 'zustand'
import type { FileNode } from '../types'

interface ContextMenuState {
  isOpen: boolean
  position: { x: number; y: number }
  targetNode: FileNode | null

  openMenu: (position: { x: number; y: number }, node: FileNode | null) => void
  closeMenu: () => void
}

export const useContextMenuStore = create<ContextMenuState>()((set) => ({
  isOpen: false,
  position: { x: 0, y: 0 },
  targetNode: null,

  openMenu: (position, node) => set({ isOpen: true, position, targetNode: node }),
  closeMenu: () => set({ isOpen: false, targetNode: null }),
}))
