import { ExcludedFilesSection } from './ExcludedFilesSection'
import type { ReactElement } from 'react'
import { FolderOpen, Plus, X, FileText } from 'lucide-react'
import { basename } from '@renderer/lib/pathUtils'
import { useSettingsStore, useMaekWorkspaces } from '../stores/settingsStore'
import { HiddenFilesSection } from './HiddenFilesSection'

export function WorkspacePage(): ReactElement {
  const maekWorkspaces = useMaekWorkspaces()
  const addMaekWorkspace = useSettingsStore((s) => s.addMaekWorkspace)
  const removeMaekWorkspace = useSettingsStore((s) => s.removeMaekWorkspace)

  const handleAddFolder = async (): Promise<void> => {
    try {
      const result = await window.api.openDirectory()
      if (result.success) {
        const { rootPath } = result.data
        // Initialize .maek folder
        const initResult = await window.api.initMaek(rootPath)
        if (initResult.success) {
          const workspace = { path: rootPath, name: basename(rootPath) }
          // Persist to electron-store
          await window.api.registerWorkspace(workspace)
          // Update local state
          addMaekWorkspace(workspace)
        }
      }
    } catch (error) {
      console.error('Failed to open directory:', error)
    }
  }

  const handleRemoveFolder = async (folderPath: string): Promise<void> => {
    try {
      // Persist to electron-store
      await window.api.unregisterWorkspace(folderPath)
      // Update local state
      removeMaekWorkspace(folderPath)
    } catch (error) {
      console.error('Failed to remove workspace:', error)
    }
  }

  return (
    <div className="space-y-8">
      {/* Workspace Folders Section */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Folders</h3>

        <div className="space-y-2">
          {maekWorkspaces.map((workspace) => (
            <div
              key={workspace.path}
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-input-bg)] group"
            >
              <FolderOpen className="w-4 h-4 text-muted-text shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-neutral-ink truncate">{basename(workspace.path)}</p>
                <p className="text-xs text-muted-text truncate">{workspace.path}</p>
              </div>
              <button
                onClick={() => handleRemoveFolder(workspace.path)}
                className="w-6 h-6 flex items-center justify-center rounded-full text-muted-text hover:text-neutral-ink hover:bg-[var(--color-overlay-bg)] transition-colors opacity-0 group-hover:opacity-100"
                aria-label={`Remove ${basename(workspace.path)}`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}

          {maekWorkspaces.length === 0 && (
            <div className="flex items-center gap-3 px-3 py-4 rounded-lg border border-dashed border-[var(--color-input-border)] bg-[var(--color-overlay-bg)]">
              <FileText className="w-4 h-4 text-muted-text/50 shrink-0" />
              <p className="text-sm text-muted-text">No workspace folders configured</p>
            </div>
          )}

          <button
            onClick={handleAddFolder}
            className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-dashed border-[var(--color-input-border)] bg-[var(--color-overlay-bg)] text-sm text-muted-text hover:text-neutral-ink hover:border-[var(--color-input-border-focus)] hover:bg-[var(--color-input-bg)] transition-colors w-full"
          >
            <Plus className="w-4 h-4" />
            Add Folder
          </button>
        </div>
      </section>

      {/* Hidden files for the open workspace */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Hidden Files</h3>
        <HiddenFilesSection />
      </section>
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">
          Excluded Files and Watching
        </h3>
        <ExcludedFilesSection />
      </section>
    </div>
  )
}
