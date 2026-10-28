import type { ReactElement, ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { AlertTriangle, Loader2 } from 'lucide-react'
import { Button } from './Button'
import { useRestoreFocus } from '../hooks/useRestoreFocus'

const MAX_LISTED_ITEMS = 5

export interface ConfirmDialogProps {
  open: boolean
  title: string
  description: ReactNode
  confirmLabel: string
  /** Label shown on the confirm button while `busy` is true. */
  busyLabel?: string
  /** Names of the targets. Shown as a list when there is more than one. */
  items?: string[]
  /** Locks both buttons and blocks Escape / outside-click dismissal. */
  busy?: boolean
  onCancel: () => void
  onConfirm: () => void
}

/**
 * Shared confirmation dialog for destructive actions (e.g. moving files to Trash).
 * Radix traps focus while open and returns it to the previously focused element.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  busyLabel,
  items,
  busy = false,
  onCancel,
  onConfirm
}: ConfirmDialogProps): ReactElement {
  const restoreFocus = useRestoreFocus(open)
  const listed = items && items.length > 1 ? items.slice(0, MAX_LISTED_ITEMS) : []
  const hiddenCount = items && items.length > MAX_LISTED_ITEMS ? items.length - MAX_LISTED_ITEMS : 0

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !busy) onCancel()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/20 backdrop-blur-sm" />
        <Dialog.Content
          className="glass-modal fixed left-1/2 top-1/2 z-[71] w-[min(420px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 p-5 text-neutral-ink outline-none"
          onCloseAutoFocus={restoreFocus}
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault()
          }}
          onPointerDownOutside={(event) => {
            if (busy) event.preventDefault()
          }}
          onInteractOutside={(event) => {
            if (busy) event.preventDefault()
          }}
        >
          <div className="flex items-start gap-3.5">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-destructive-hover-bg)] text-[var(--color-destructive)]">
              <AlertTriangle size={18} aria-hidden />
            </div>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="text-[15px] font-semibold">{title}</Dialog.Title>
              <Dialog.Description className="mt-1.5 text-sm leading-5 text-muted-text">
                {description}
              </Dialog.Description>
              {listed.length > 0 && (
                <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-input-bg)] px-3 py-2 text-sm">
                  {listed.map((item, index) => (
                    <li key={`${item}-${index}`} className="truncate" title={item}>
                      {item}
                    </li>
                  ))}
                  {hiddenCount > 0 && (
                    <li className="text-muted-text">
                      and {hiddenCount} more {hiddenCount === 1 ? 'item' : 'items'}
                    </li>
                  )}
                </ul>
              )}
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="focus-ring-red"
              disabled={busy}
              onClick={onCancel}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="focus-ring-red"
              disabled={busy}
              aria-busy={busy}
              onClick={onConfirm}
            >
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              {busy ? (busyLabel ?? confirmLabel) : confirmLabel}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
