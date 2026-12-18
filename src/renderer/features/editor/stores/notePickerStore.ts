import { create } from 'zustand'
import type { FileNode } from '@shared/types'

interface NotePickerState {
  isOpen: boolean
  position: { x: number; y: number }
  /** The note the picker was opened from; it is not offered as a target. */
  sourcePath: string | null
  onSelect: ((file: FileNode) => void) | null
  open: (
    position: { x: number; y: number },
    onSelect: (file: FileNode) => void,
    sourcePath: string | null
  ) => void
  close: () => void
}

export const useNotePickerStore = create<NotePickerState>((set) => ({
  isOpen: false,
  position: { x: 0, y: 0 },
  sourcePath: null,
  onSelect: null,
  open: (position, onSelect, sourcePath) => set({ isOpen: true, position, onSelect, sourcePath }),
  close: () => set({ isOpen: false, onSelect: null, sourcePath: null })
}))
