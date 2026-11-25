import { useState, type ReactElement } from 'react'
import picomatch from 'picomatch'
import { Button, useToast } from '@renderer/shared/components'
import { useExplorerSettingsStore } from '@renderer/features/explorer/stores/explorerSettingsStore'
import type { ExplorerSettings } from '@shared/types'

export function ExcludedFilesSection(): ReactElement {
  const settings = useExplorerSettingsStore()
  const [pattern, setPattern] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const { showToast } = useToast()
  const patterns = settings.excludePatterns ?? []
  const deferred = settings.deferredFolders ?? []
  const save = async (patch: Partial<ExplorerSettings>): Promise<boolean> => {
    setSaving(true)
    try {
      const saved = await settings.updateSettings(patch)
      if (!saved) showToast('Could not save explorer settings', 'error')
      return saved
    } catch {
      showToast('Could not save explorer settings', 'error')
      return false
    } finally {
      setSaving(false)
    }
  }
  const add = async (): Promise<void> => {
    const value = pattern.trim()
    try {
      if (!value || value.startsWith('/') || value.split('/').includes('..'))
        throw new Error('Enter a workspace-relative glob pattern.')
      picomatch.scan(value)
      picomatch.makeRe(value, { strictBrackets: true })
      if (patterns.includes(value)) throw new Error('This pattern is already listed.')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Invalid glob pattern.')
      return
    }
    if (await save({ excludePatterns: [...patterns, value] })) {
      setPattern('')
      setError('')
    }
  }
  if (!settings.rootPath)
    return <p className="text-sm text-muted-text">Open a workspace to manage excluded files</p>
  return (
    <div className="space-y-3 text-sm text-neutral-ink">
      <p className="text-xs text-muted-text">
        Workspace-relative patterns hide items from the tree and search.
      </p>
      <ul className="space-y-1">
        {patterns.map((value) => (
          <li key={value} className="flex items-center justify-between gap-2">
            <code className="truncate">{value}</code>
            <Button
              size="sm"
              variant="ghost"
              disabled={saving}
              aria-label={`Remove ${value}`}
              onClick={() => void save({ excludePatterns: patterns.filter((p) => p !== value) })}
            >
              Remove
            </Button>
          </li>
        ))}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          void add()
        }}
      >
        <input
          className="focus-ring-red min-w-0 flex-1 rounded-lg border border-[var(--color-input-border)] bg-[var(--color-input-bg)] px-3 py-1.5"
          aria-label="Exclude pattern"
          aria-invalid={!!error}
          aria-describedby={error ? 'exclude-pattern-error' : undefined}
          value={pattern}
          placeholder="**/*.tmp or archive/**"
          onChange={(event) => {
            setPattern(event.target.value)
            setError('')
          }}
        />
        <Button size="sm" type="submit" disabled={saving || !pattern.trim()}>
          Add
        </Button>
      </form>
      {error && (
        <p id="exclude-pattern-error" role="alert" className="text-xs text-red-500">
          {error}
        </p>
      )}
      {deferred.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs text-muted-text">
            Folders read only when you open them in the tree. Their notes still appear in Backlinks
            and All notes.
          </p>
          <ul className="space-y-1">
            {deferred.map((folder) => (
              <li key={folder} className="flex items-center justify-between gap-2">
                <code className="truncate" title={folder}>
                  {folder}
                </code>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={saving}
                  aria-label={`Always load ${folder}`}
                  onClick={() =>
                    void save({ deferredFolders: deferred.filter((item) => item !== folder) })
                  }
                >
                  Always load
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          disabled={saving}
          checked={settings.respectGitignore ?? false}
          onChange={(event) => void save({ respectGitignore: event.target.checked })}
        />
        Hide files listed in .gitignore
      </label>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          disabled={saving}
          checked={settings.watchMode === 'polling'}
          onChange={(event) =>
            void save({ watchMode: event.target.checked ? 'polling' : 'native' })
          }
        />
        Use polling for this workspace (for network drives; uses more CPU)
      </label>
    </div>
  )
}
