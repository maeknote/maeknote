import { FilePicker } from './FilePicker'
import { closeTabAfterSave } from '../services/tabSaveService'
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
  const [picker, setPicker] = useState<{ viewId: string; paneId: string } | null>(null)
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
        <MenuItem
          label="Open to Side"
          onClick={() => {
            let state = useTabStore.getState()
            if (state.splitLayout === 'single') {
              state.setSplitLayout('columns-2')
              state = useTabStore.getState()
            }
            const index = state.splitPanes.findIndex((pane) => pane.id === state.activePaneId)
            const next = state.splitPanes[(index + 1) % state.splitPanes.length]
            const empty =
              state.splitPanes.slice(index + 1).find((pane) => !pane.activeTabId) ??
              state.splitPanes.find((pane) => !pane.activeTabId)
            const target = empty ?? next
            if (target) setPicker({ viewId: state.activeViewGroupId, paneId: target.id })
            handleClose()
          }}
        />
        {layout !== 'single' && (
          <MenuItem
            label="Open in This Pane"
            onClick={() => {
              const state = useTabStore.getState()
              setPicker({ viewId: state.activeViewGroupId, paneId: state.activePaneId })
              handleClose()
            }}
          />
        )}
        {layout !== 'single' && (
          <MenuItem
            label="Remove from Split"
            onClick={() => {
              const state = useTabStore.getState()
              state.removeFromSplit(state.activePaneId)
              handleClose()
            }}
          />
        )}
        {layout !== 'single' && (
          <MenuItem
            label="Open as Single Tab"
            onClick={() => {
              const state = useTabStore.getState()
              if (state.activeTabId) state.openAsSingle(state.activeTabId)
              handleClose()
            }}
          />
        )}
        <MenuItem
          label="Close File Everywhere"
          onClick={() => {
            const id = useTabStore.getState().activeTabId
            if (id) void closeTabAfterSave(id)
            handleClose()
          }}
        />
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
        {SPLIT_LAYOUT_OPTIONS.filter((option) => option.layout !== 'single').map((option) => (
          <MenuItem
            key={`new-${option.layout}`}
            label={`New Split Tab — ${option.label}`}
            onClick={() => {
              useTabStore.getState().createSplitView(option.layout)
              handleClose()
            }}
          />
        ))}
      </FloatingMenu>
      {picker && <FilePicker targetPane={picker} onClose={() => setPicker(null)} />}
    </>
  )
}
