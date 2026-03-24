import type { ReactElement } from 'react'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { FolderOpen, Loader2 } from 'lucide-react'
import { Button } from '@renderer/shared/components'

interface FirstWorkspaceSetupModalProps {
  isOpen: boolean
  rootPath: string
  folderName: string
  error: string | null
  isPickingLocation: boolean
  isCreatingWorkspace: boolean
  onFolderNameChange: (value: string) => void
  onChooseLocation: () => void
  onCreate: () => void
  onSkip: () => void
}

export function FirstWorkspaceSetupModal({
  isOpen,
  rootPath,
  folderName,
  error,
  isPickingLocation,
  isCreatingWorkspace,
  onFolderNameChange,
  onChooseLocation,
  onCreate,
  onSkip
}: FirstWorkspaceSetupModalProps): ReactElement | null {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!isOpen) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [isOpen])

  if (!isOpen) return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
      <div className="absolute inset-0 bg-black/20 backdrop-blur-sm" />

      <div className="relative w-full max-w-[560px] overflow-hidden glass-modal">
        <div className="border-b border-[var(--glass-border)] px-6 py-4">
          <p className="text-sm font-medium text-neutral-ink">Create your first workspace</p>
          <p className="mt-1 text-sm text-muted-text">
            Choose where MaekNote should create your first folder.
          </p>
        </div>

        <div className="space-y-5 px-6 py-5">
          <div className="rounded-xl border border-[var(--glass-border)] bg-surface-overlay px-4 py-3">
            <p className="text-xs uppercase tracking-wider text-muted-text">Parent location</p>
            <div className="mt-2 flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-surface-overlay text-muted-text">
                <FolderOpen className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-neutral-ink">{rootPath}</p>
                <p className="mt-0.5 text-xs text-muted-text">
                  The workspace folder will be created inside this directory.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onChooseLocation}
                disabled={isPickingLocation || isCreatingWorkspace}
                className="shrink-0 bg-transparent"
              >
                {isPickingLocation ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Choose location
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="first-workspace-name"
              className="text-xs uppercase tracking-wider text-muted-text"
            >
              Folder name
            </label>
            <input
              id="first-workspace-name"
              ref={inputRef}
              type="text"
              value={folderName}
              onChange={(event) => onFolderNameChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  onCreate()
                }
              }}
              spellCheck={false}
              disabled={isCreatingWorkspace}
              className="w-full rounded-lg border border-[var(--color-input-border)] bg-[var(--color-input-bg)] px-3 py-2 text-sm text-neutral-ink placeholder:text-muted-text focus:border-[var(--color-input-border-focus)] focus:outline-none"
              placeholder="MaekNote folder"
            />
          </div>

          {error ? (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-500">
              {error}
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--glass-border)] px-6 py-4">
          <Button
            type="button"
            variant="ghost"
            onClick={onSkip}
            disabled={isCreatingWorkspace}
            className="text-muted-text hover:text-neutral-ink"
          >
            Skip for now
          </Button>
          <Button type="button" onClick={onCreate} disabled={isCreatingWorkspace}>
            {isCreatingWorkspace ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Create workspace
          </Button>
        </div>
      </div>
    </div>,
    document.body
  )
}
