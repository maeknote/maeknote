import { useRef, useState, type ReactElement } from 'react'
import { GripVertical } from 'lucide-react'
import { FloatingMenu, MenuItem, MenuSeparator, useToast } from '@renderer/shared/components'
import { paneOrder } from '@shared/layoutTree'
import { beginPaneDrag, endPaneDrag } from '@renderer/shared/stores/paneDragStore'
import { useTabStore } from '../stores/tabStore'
import { applyPaneDrop } from '../services/paneDropService'
import { resolvePaneDrop } from '../utils/paneDrop'

export function PaneGrip({
  paneId,
  documentId,
  name
}: {
  paneId: string
  documentId: string
  name: string
}): ReactElement | null {
  const view = useTabStore((state) =>
    state.viewGroups.find((item) => item.id === state.activeViewGroupId)
  )
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const dragged = useRef(false)
  const dragToken = useRef<string | null>(null)
  const { showToast } = useToast()
  if (!view || view.panes.length === 1) return null
  // Pane numbers follow reading order, the same order as the tab label.
  const ordered = paneOrder(view.tree).flatMap((id) => view.panes.filter((pane) => pane.id === id))
  const source = { kind: 'pane' as const, paneId, documentId, name }
  const close = (): void => {
    setPosition(null)
    button.current?.focus({ preventScroll: true })
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        draggable
        className="icon-button pane-grip focus-bg"
        aria-label="Move or swap this pane"
        aria-haspopup="menu"
        aria-expanded={!!position}
        data-tooltip="Drag to move or swap this pane"
        onMouseDown={() => {
          dragged.current = false
        }}
        onDragStart={(event) => {
          event.stopPropagation()
          dragged.current = true
          setPosition(null)
          dragToken.current = beginPaneDrag(event.dataTransfer, source)
        }}
        onDragEnd={() => {
          endPaneDrag(dragToken.current)
          setTimeout(() => {
            dragged.current = false
          }, 0)
        }}
        onClick={() => {
          if (dragged.current) return
          const rect = button.current?.getBoundingClientRect()
          if (rect) setPosition(position ? null : { x: rect.left, y: rect.bottom })
        }}
      >
        <GripVertical size={14} />
      </button>
      <FloatingMenu isOpen={!!position} position={position} onClose={close} anchorRef={button}>
        {ordered.map((pane, index) =>
          pane.id === paneId ? null : (
            <MenuItem
              key={pane.id}
              label={`${pane.activeTabId ? 'Swap with' : 'Move to'} Pane ${index + 1}`}
              onClick={() => {
                setPosition(null)
                void applyPaneDrop({
                  view,
                  source,
                  hoveredId: pane.id,
                  preview: resolvePaneDrop(view, source, pane.id)
                }).then((result) => {
                  if (result.status === 'failed') showToast(result.message, 'error')
                  if (result.status !== 'applied') button.current?.focus({ preventScroll: true })
                  else requestAnimationFrame(() => button.current?.focus({ preventScroll: true }))
                })
              }}
            />
          )
        )}
        <MenuSeparator />
        <MenuItem
          label="Take Out of Split"
          onClick={() => {
            setPosition(null)
            useTabStore.getState().separatePane(paneId)
          }}
        />
      </FloatingMenu>
    </>
  )
}
