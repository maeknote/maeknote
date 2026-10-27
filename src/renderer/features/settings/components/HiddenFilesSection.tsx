import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { EyeOff, File, Folder, Loader2 } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useToast } from '@renderer/shared/components'
import type { HiddenEntry } from '@shared/types'
// File path import (not the explorer barrel): explorer already imports settings.
import { useExplorerSettingsStore } from '@renderer/features/explorer/stores/explorerSettingsStore'

interface SwitchProps {
  checked: boolean
  disabled?: boolean
  label: string
  onChange: () => void
}

function Switch({ checked, disabled, label, onChange }: SwitchProps): ReactElement {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={cn(
        'focus-ring-red relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-maek-red' : 'bg-[var(--color-input-border)]'
      )}
    >
      <span
        className={cn(
          'absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform',
          checked && 'translate-x-4'
        )}
      />
    </button>
  )
}

type ListState =
  | { status: 'loading' }
  | { status: 'ready'; entries: HiddenEntry[]; truncated: boolean }
  | { status: 'error'; error: string }

/**
 * Hidden files for the open workspace: one switch shows every dot entry, and
 * each listed entry can be shown on its own while that switch is off.
 */
export function HiddenFilesSection(): ReactElement {
  const rootPath = useExplorerSettingsStore((s) => s.rootPath)
  const showHiddenFiles = useExplorerSettingsStore((s) => s.showHiddenFiles)
  const shownHiddenPaths = useExplorerSettingsStore((s) => s.shownHiddenPaths)
  const [list, setList] = useState<ListState>({ status: 'loading' })
  const { showToast } = useToast()

  // Re-list after each change: a newly shown folder may hold its own dot entries.
  useEffect(() => {
    if (!rootPath) return
    let cancelled = false
    void window.api.listHiddenEntries(rootPath).then((result) => {
      if (cancelled) return
      setList(
        result.success
          ? { status: 'ready', entries: result.entries, truncated: result.truncated }
          : { status: 'error', error: result.error }
      )
    })
    return () => {
      cancelled = true
    }
  }, [rootPath, shownHiddenPaths])

  const handleToggleAll = useCallback(async (): Promise<void> => {
    const saved = await useExplorerSettingsStore.getState().setShowHiddenFiles(!showHiddenFiles)
    if (!saved) showToast('Could not save the hidden files setting', 'error')
  }, [showHiddenFiles, showToast])

  const handleToggleEntry = useCallback(
    async (path: string, show: boolean): Promise<void> => {
      const saved = await useExplorerSettingsStore.getState().setHiddenPathShown(path, show)
      if (!saved) showToast('Could not save the hidden files setting', 'error')
    },
    [showToast]
  )

  if (!rootPath) {
    return (
      <div className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-input-bg)]">
        <EyeOff className="w-4 h-4 text-muted-text shrink-0" />
        <p className="text-sm text-muted-text">Open a workspace to manage hidden files</p>
      </div>
    )
  }

  const shown = new Set(shownHiddenPaths)

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-input-bg)]">
        <EyeOff className="w-4 h-4 text-muted-text shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-sm text-neutral-ink">Show all hidden files</p>
          <p className="text-xs text-muted-text">
            Files and folders starting with a dot. .git and build folders always stay hidden.
          </p>
        </div>
        <Switch
          checked={showHiddenFiles}
          label="Show all hidden files"
          onChange={() => void handleToggleAll()}
        />
      </div>

      <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-input-bg)]">
        <p className="px-3 pt-2.5 pb-1.5 text-xs text-muted-text">
          {showHiddenFiles
            ? 'All hidden items are shown. Turn off the switch above to pick them one by one.'
            : 'Hidden items in this workspace'}
        </p>

        {list.status === 'loading' && (
          <div className="flex items-center gap-2 px-3 pb-3 text-sm text-muted-text">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Looking for hidden items...
          </div>
        )}

        {list.status === 'error' && <p className="px-3 pb-3 text-sm text-red-500">{list.error}</p>}

        {list.status === 'ready' && list.entries.length === 0 && (
          <p className="px-3 pb-3 text-sm text-muted-text">No hidden items in this workspace</p>
        )}

        {list.status === 'ready' && list.entries.length > 0 && (
          <ul className="max-h-64 overflow-y-auto pb-1">
            {list.entries.map((entry) => {
              const isShown = showHiddenFiles || shown.has(entry.path)
              const Icon = entry.isDir ? Folder : File
              return (
                <li
                  key={entry.path}
                  className="flex items-center gap-2.5 px-3 py-1.5 hover:bg-[var(--color-overlay-bg)]"
                >
                  <Icon className="w-3.5 h-3.5 text-muted-text shrink-0" />
                  <span
                    className={cn(
                      'flex-1 min-w-0 truncate font-mono text-xs',
                      isShown ? 'text-neutral-ink' : 'text-muted-text'
                    )}
                    title={entry.path}
                  >
                    {entry.path}
                  </span>
                  <Switch
                    checked={isShown}
                    disabled={showHiddenFiles}
                    label={`Show ${entry.path}`}
                    onChange={() => void handleToggleEntry(entry.path, !shown.has(entry.path))}
                  />
                </li>
              )
            })}
          </ul>
        )}

        {list.status === 'ready' && list.truncated && (
          <p className="px-3 pb-2.5 text-xs text-muted-text">
            Showing the first {list.entries.length} items. This workspace is large.
          </p>
        )}
      </div>
    </div>
  )
}
