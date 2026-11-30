import { FilePicker } from './FilePicker'
import { closeTabAfterSave } from '../services/tabSaveService'
import { useCallback, useRef, useState, type ReactElement } from 'react'
import { Columns2, FolderOpen } from 'lucide-react'
import { FloatingMenu, MenuItem } from '@renderer/shared/components'
import { cn } from '@renderer/lib/utils'
import { useSplitLayout, useTabStore } from '../stores/tabStore'
import { SPLIT_LAYOUT_OPTIONS } from '../utils/splitLayoutOptions'

/** Split layout button and its layout menu, shown in the file header. */
export function SplitLayoutControl({ paneId }: { paneId?: string }): ReactElement {
  // Null when the tree is a shape built by hand: no preset is marked selected.
  const layout = useSplitLayout()
  const isSplit = useTabStore((state) => state.splitPanes.length > 1)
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
      {paneId && isSplit && (
        <button
          type="button"
          className="file-header-meta-button focus-bg"
          aria-label="Change note in this pane"
          onClick={handleChangeNote}
        >
          <FolderOpen size={14} className="shrink-0" />
          <span>Change note</span>
        </button>
      )}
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
        {isSplit && <MenuItem label="Change Note in This Pane" onClick={handleChangeNote} />}
        {isSplit && (
          <MenuItem
            label="Remove from Split"
            onClick={() => {
              const state = useTabStore.getState()
              state.removeFromSplit(paneId ?? state.activePaneId)
              handleClose()
            }}
          />
        )}
        {isSplit && (
          <MenuItem
            label="Separate Pane"
            onClick={() => {
              const state = useTabStore.getState()
              state.separatePane(paneId ?? state.activePaneId)
              handleClose()
            }}
          />
        )}
        {isSplit && (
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
