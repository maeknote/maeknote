import { FilePicker } from './FilePicker'
import { useCallback, useRef, useState, type ReactElement } from 'react'
import { LayoutPanelLeft } from 'lucide-react'
import { FloatingMenu, MenuItem, MenuSeparator } from '@renderer/shared/components'
import { cn } from '@renderer/lib/utils'
import { MAX_SPLIT_PANES, presetPaneCount } from '@shared/layoutTree'
import { useTabStore } from '../stores/tabStore'
import { SPLIT_LAYOUT_OPTIONS } from '../utils/splitLayoutOptions'

/**
 * Pane actions button in a pane's file header. Every action acts on this pane:
 * change its note, open a note beside it, take it out of the split, or split it
 * into a preset shape.
 */
export function SplitLayoutControl({ paneId }: { paneId?: string }): ReactElement {
  const paneCount = useTabStore((state) => state.splitPanes.length)
  const isSplit = useTabStore((state) => state.splitPanes.length > 1)
  // Taking a pane out needs another pane with a note to stay behind.
  const canTakeOut = useTabStore((state) => {
    const id = paneId ?? state.activePaneId
    return state.splitPanes.some((pane) => pane.id !== id && pane.activeTabId)
  })
  const [picker, setPicker] = useState<{ viewId: string; paneId: string } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)

  const handleToggle = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect()
    if (!rect) return
    setPosition((current) => (current ? null : { x: rect.left, y: rect.bottom }))
  }, [])

  const handleClose = useCallback(() => setPosition(null), [])
  const handleChangeNote = useCallback(() => {
    const state = useTabStore.getState()
    setPicker({ viewId: state.activeViewGroupId, paneId: paneId ?? state.activePaneId })
    handleClose()
  }, [paneId, handleClose])

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={cn('icon-button', position && 'bg-surface-overlay-strong text-neutral-ink')}
        aria-label="Pane actions"
        onClick={handleToggle}
      >
        <LayoutPanelLeft size={14} />
      </button>
      <FloatingMenu
        isOpen={position !== null}
        position={position}
        onClose={handleClose}
        anchorRef={buttonRef}
        minWidth={190}
      >
        {isSplit && <MenuItem label="Change Note…" onClick={handleChangeNote} />}
        <MenuItem
          label="Open to Side"
          title="Add a pane to the right of this one and choose its note"
          disabled={paneCount >= MAX_SPLIT_PANES}
          onClick={() => {
            const state = useTabStore.getState()
            const target = state.openPaneToSide(paneId ?? state.activePaneId)
            if (target) setPicker({ viewId: state.activeViewGroupId, paneId: target })
            handleClose()
          }}
        />
        {isSplit && (
          <MenuItem
            label="Take Out of Split"
            title="Move this pane into its own tab"
            disabled={!canTakeOut}
            onClick={() => {
              const state = useTabStore.getState()
              state.separatePane(paneId ?? state.activePaneId)
              handleClose()
            }}
          />
        )}
        <MenuSeparator />
        <div className="px-2 pb-1 pt-1.5 text-[11px] font-medium text-muted-text">Split into</div>
        {SPLIT_LAYOUT_OPTIONS.map((option) => {
          const preset = option.layout
          if (preset === 'single') return null
          const Icon = option.icon
          return (
            <MenuItem
              key={preset}
              icon={<Icon className="h-4 w-4" />}
              label={option.label}
              // A split holds at most four panes, this one included.
              disabled={paneCount + presetPaneCount(preset) - 1 > MAX_SPLIT_PANES}
              onClick={() => {
                const state = useTabStore.getState()
                state.splitPaneInto(paneId ?? state.activePaneId, preset)
                handleClose()
              }}
            />
          )
        })}
      </FloatingMenu>
      {picker && <FilePicker targetPane={picker} onClose={() => setPicker(null)} />}
    </>
  )
}
