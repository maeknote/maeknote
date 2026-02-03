import { useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { FilePlus, FolderOpen } from 'lucide-react'

interface NewNoteMenuProps {
  onClose: () => void
  onCreateNote: () => void
  onOpenFilePicker: () => void
  anchorRef: RefObject<HTMLButtonElement | null>
}

export function NewNoteMenu({ onClose, onCreateNote, onOpenFilePicker, anchorRef }: NewNoteMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)

  // Calculate position from anchor element
  useEffect(() => {
    if (anchorRef.current) {
      const rect = anchorRef.current.getBoundingClientRect()
      setPosition({ top: rect.bottom + 4, left: rect.left })
    }
  }, [anchorRef])

  // Close on outside click
  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    document.addEventListener('mousedown', handleMouseDown)
    return () => document.removeEventListener('mousedown', handleMouseDown)
  }, [onClose])

  // Close on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  if (!position) return null

  return createPortal(
    <div
      ref={menuRef}
      className="fixed z-50 rounded-lg py-1 min-w-[180px] bg-white/70 backdrop-blur-xl border border-white/50 shadow-[0_8px_32px_rgba(0,0,0,0.08),0_2px_8px_rgba(0,0,0,0.04),inset_0_0_0_1px_rgba(255,255,255,0.6)]"
      style={{ top: position.top, left: position.left }}
    >
      <button
        onClick={() => {
          onCreateNote()
          onClose()
        }}
        className="w-full flex items-center gap-2 mx-1 px-2 py-1.5 rounded-md text-sm text-neutral-ink hover:bg-black/[0.06] transition-colors"
        style={{ width: 'calc(100% - 8px)' }}
      >
        <FilePlus className="w-4 h-4 text-muted-text" />
        New Note
      </button>
      <button
        onClick={() => {
          onOpenFilePicker()
          onClose()
        }}
        className="w-full flex items-center gap-2 mx-1 px-2 py-1.5 rounded-md text-sm text-neutral-ink hover:bg-black/[0.06] transition-colors"
        style={{ width: 'calc(100% - 8px)' }}
      >
        <FolderOpen className="w-4 h-4 text-muted-text" />
        Open Existing
      </button>
    </div>,
    document.body
  )
}
