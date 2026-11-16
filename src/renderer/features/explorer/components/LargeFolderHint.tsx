import type { ReactElement } from 'react'
import { useEffect, useState } from 'react'
import { useToast } from '@renderer/shared/components'
import { folderExcludePattern } from '@shared/excludePatterns'
import { useWorkspaceStore } from '../stores/workspaceStore'
import { useExplorerSettingsStore } from '../stores/explorerSettingsStore'
import {
  describeHint,
  findLargeFolderHints,
  type LargeFolderHint as Hint
} from '../utils/largeFolderHints'

/** Tree changes come in bursts; recount once they settle. */
const RECOUNT_DELAY_MS = 1_000

/**
 * Suggests reading the largest folder that is almost all non-notes only when
 * it is opened (or excluding it). Shown once per folder: every answer is
 * remembered in `.maek/explorer-settings.json` (a deferred folder, an exclude
 * pattern, or a dismissal). The app never changes the tree on its own.
 */
export function LargeFolderHint(): ReactElement | null {
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const rawFiles = useWorkspaceStore((s) => s.rawFiles)
  const treeReady = useWorkspaceStore((s) => s.treeStatus === 'ready')
  const settingsRoot = useExplorerSettingsStore((s) => s.rootPath)
  const settingsLoaded = useExplorerSettingsStore((s) => s.loaded)
  const dismissed = useExplorerSettingsStore((s) => s.dismissedFolderHints)
  const deferredFolders = useExplorerSettingsStore((s) => s.deferredFolders)
  const excludePatterns = useExplorerSettingsStore((s) => s.excludePatterns)
  const updateSettings = useExplorerSettingsStore((s) => s.updateSettings)
  const { showToast } = useToast()
  const [hint, setHint] = useState<Hint | null>(null)
  const [busy, setBusy] = useState(false)

  const ready = Boolean(rootPath) && treeReady && settingsLoaded && settingsRoot === rootPath

  useEffect(() => {
    if (!ready || !rootPath) {
      setHint(null)
      return
    }
    // A deferred folder that was opened has all its entries again; never suggest it twice.
    const answered = [...(dismissed ?? []), ...(deferredFolders ?? [])]
    const timer = setTimeout(() => {
      setHint(findLargeFolderHints(rawFiles, rootPath, answered)[0] ?? null)
    }, RECOUNT_DELAY_MS)
    return () => clearTimeout(timer)
  }, [ready, rootPath, rawFiles, dismissed, deferredFolders])

  if (!hint) return null

  const name = hint.relativePath.split('/').slice(-2).join('/')
  const patterns = excludePatterns ?? []

  const exclude = async (): Promise<void> => {
    setBusy(true)
    const pattern = folderExcludePattern(hint.relativePath)
    const saved = await updateSettings({ excludePatterns: [...patterns, pattern] })
    setBusy(false)
    if (!saved) {
      showToast('Could not save the exclusion', 'error')
      return
    }
    setHint(null)
    showToast(`Excluded ${name}`, 'info', {
      label: 'Undo',
      onClick: () => {
        const current = useExplorerSettingsStore.getState().excludePatterns ?? []
        void updateSettings({ excludePatterns: current.filter((item) => item !== pattern) })
      }
    })
  }

  const defer = async (): Promise<void> => {
    setBusy(true)
    const folder = hint.relativePath
    const saved = await updateSettings({ deferredFolders: [...(deferredFolders ?? []), folder] })
    setBusy(false)
    if (!saved) {
      showToast('Could not save the setting', 'error')
      return
    }
    setHint(null)
    showToast(`${name} now loads when you open it`, 'info', {
      label: 'Undo',
      onClick: () => {
        const current = useExplorerSettingsStore.getState().deferredFolders ?? []
        void updateSettings({ deferredFolders: current.filter((item) => item !== folder) })
      }
    })
  }

  const dismiss = async (): Promise<void> => {
    setBusy(true)
    await updateSettings({ dismissedFolderHints: [...(dismissed ?? []), hint.relativePath] })
    setBusy(false)
    setHint(null)
  }

  return (
    <div
      role="status"
      className="mx-3 mb-2 rounded-md border border-[var(--color-border-subtle)] bg-surface-overlay px-3 py-2 text-xs leading-snug text-muted-text"
    >
      <p>
        <span className="font-medium text-neutral-ink" title={hint.relativePath}>
          {name}
        </span>{' '}
        {describeHint(hint)}
      </p>
      <div className="mt-1.5 flex gap-3">
        <button
          disabled={busy}
          onClick={() => void defer()}
          title="Keep it in the tree and read it when you open it. Its notes stay in Backlinks and All notes."
          className="text-maek-red hover:underline disabled:opacity-50"
        >
          Load when opened
        </button>
        <button
          disabled={busy}
          onClick={() => void exclude()}
          title={
            hint.notes > 0
              ? `Hide this folder and the ${hint.notes} ${hint.notes === 1 ? 'note' : 'notes'} inside it`
              : 'Hide this folder'
          }
          className="hover:underline disabled:opacity-50"
        >
          Exclude
        </button>
        <button
          disabled={busy}
          onClick={() => void dismiss()}
          className="hover:underline disabled:opacity-50"
        >
          Not now
        </button>
      </div>
    </div>
  )
}
