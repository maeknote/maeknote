import { useEffect, useState, type ReactElement, type RefObject } from 'react'
import { AudioLines, FilePlus, FolderOpen, Table } from 'lucide-react'
import { FloatingMenu, MenuItem, MenuSeparator } from '@renderer/shared/components'

interface NewNoteMenuProps {
  onClose: () => void
  onCreateNote: () => void
  onCreateDatabase: () => void
  onCreateMeetingNote: () => void
  onOpenFilePicker: () => void
  anchorRef: RefObject<HTMLButtonElement | null>
}

export function NewNoteMenu({
  onClose,
  onCreateNote,
  onCreateDatabase,
  onCreateMeetingNote,
  onOpenFilePicker,
  anchorRef
}: NewNoteMenuProps): ReactElement {
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)

  // Calculate position from anchor element
  useEffect(() => {
    if (anchorRef.current) {
      const rect = anchorRef.current.getBoundingClientRect()
      setPosition({ x: rect.left, y: rect.bottom })
    }
  }, [anchorRef])

  return (
    <FloatingMenu isOpen={!!position} position={position} onClose={onClose} anchorRef={anchorRef}>
      <MenuItem
        icon={<FolderOpen className="w-4 h-4" />}
        label="Open Existing"
        onClick={() => {
          onOpenFilePicker()
          onClose()
        }}
      />
      <MenuSeparator />
      <MenuItem
        icon={<FilePlus className="w-4 h-4" />}
        label="New Note"
        onClick={() => {
          onCreateNote()
          onClose()
        }}
      />
      <MenuItem
        icon={<Table className="w-4 h-4" />}
        label="New Database"
        onClick={() => {
          onCreateDatabase()
          onClose()
        }}
      />
      <MenuItem
        icon={<AudioLines className="w-4 h-4" />}
        label="New Meeting Note"
        onClick={() => {
          onCreateMeetingNote()
          onClose()
        }}
      />
    </FloatingMenu>
  )
}
