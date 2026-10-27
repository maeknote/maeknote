import { useCallback, useRef, useState, type ReactElement } from 'react'
import { Columns2, Columns3, Grid2X2, Rows2, Rows3, Square } from 'lucide-react'
import { FloatingMenu, MenuItem } from '@renderer/shared/components'
import { cn } from '@renderer/lib/utils'
import { useSplitLayout, useTabStore } from '../stores/tabStore'
import type { EditorSplitLayout } from '../types'

const SPLIT_LAYOUT_OPTIONS: Array<{
  layout: EditorSplitLayout
  label: string
  icon: typeof Square
}> = [
  { layout: 'single', label: 'Single Pane', icon: Square },
  { layout: 'columns-2', label: 'Two Columns', icon: Columns2 },
  { layout: 'columns-3', label: 'Three Columns', icon: Columns3 },
  { layout: 'rows-2', label: 'Two Rows', icon: Rows2 },
  { layout: 'rows-3', label: 'Three Rows', icon: Rows3 },
  { layout: 'grid-2x2', label: 'Two by Two Grid', icon: Grid2X2 }
]

/** Split layout button and its layout menu, shown in the file header. */
export function SplitLayoutControl(): ReactElement {
  const layout = useSplitLayout()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)

  const handleToggle = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect()
    if (!rect) return
    setPosition((current) => (current ? null : { x: rect.left, y: rect.bottom }))
  }, [])

  const handleClose = useCallback(() => setPosition(null), [])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={cn('icon-button', position && 'bg-surface-overlay-strong text-neutral-ink')}
        aria-label="Editor split layout"
        onClick={handleToggle}
      >
        <Columns2 size={14} />
      </button>
      <FloatingMenu
        isOpen={position !== null}
        position={position}
        onClose={handleClose}
        anchorRef={buttonRef}
        minWidth={190}
      >
        {SPLIT_LAYOUT_OPTIONS.map((option) => {
          const Icon = option.icon
          return (
            <MenuItem
              key={option.layout}
              icon={<Icon className="h-4 w-4" />}
              label={option.label}
              selected={option.layout === layout}
              onClick={() => {
                useTabStore.getState().setSplitLayout(option.layout)
                handleClose()
              }}
            />
          )
        })}
      </FloatingMenu>
    </>
  )
}
