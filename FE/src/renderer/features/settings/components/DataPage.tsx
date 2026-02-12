import { FolderOpen, Github, Upload, Plus, X, FileText } from 'lucide-react'
import { useSettingsStore, useWorkspaceFolders } from '../stores/settingsStore'

// Import source options
const IMPORT_SOURCES = [
  { id: 'notion', label: 'Notion', description: 'Import from Notion workspace' },
  { id: 'obsidian', label: 'Obsidian', description: 'Import Obsidian vault' },
  { id: 'apple-notes', label: 'Apple Notes', description: 'Import from Apple Notes' },
  { id: 'markdown', label: 'Markdown', description: 'Import Markdown files' },
]

export function DataPage() {
  const workspaceFolders = useWorkspaceFolders()
  const addWorkspaceFolder = useSettingsStore((s) => s.addWorkspaceFolder)
  const removeWorkspaceFolder = useSettingsStore((s) => s.removeWorkspaceFolder)

  const handleAddFolder = async () => {
    try {
      const result = await window.api.openDirectory()
      if (result.success) {
        addWorkspaceFolder(result.data.rootPath)
        // TODO: Persist to electron-store via IPC
      }
    } catch (error) {
      console.error('Failed to open directory:', error)
    }
  }

  const handleRemoveFolder = (folderPath: string) => {
    removeWorkspaceFolder(folderPath)
    // TODO: Persist to electron-store via IPC
  }

  // Extract folder name from path
  const getFolderName = (path: string) => {
    const parts = path.split('/')
    return parts[parts.length - 1] || path
  }

  return (
    <div className="space-y-8">
      {/* Workspace Folders Section */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Workspace</h3>

        <div className="space-y-2">
          {/* Folder List */}
          {workspaceFolders.map((folder) => (
            <div
              key={folder}
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-black/5 bg-white/40 group"
            >
              <FolderOpen className="w-4 h-4 text-muted-text shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-neutral-ink truncate">{getFolderName(folder)}</p>
                <p className="text-xs text-muted-text truncate">{folder}</p>
              </div>
              <button
                onClick={() => handleRemoveFolder(folder)}
                className="w-6 h-6 flex items-center justify-center rounded-full text-muted-text hover:text-neutral-ink hover:bg-black/5 transition-colors opacity-0 group-hover:opacity-100"
                aria-label={`Remove ${getFolderName(folder)}`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}

          {/* Empty State */}
          {workspaceFolders.length === 0 && (
            <div className="flex items-center gap-3 px-3 py-4 rounded-lg border border-dashed border-black/10 bg-white/20">
              <FileText className="w-4 h-4 text-muted-text/50 shrink-0" />
              <p className="text-sm text-muted-text">
                No workspace folders configured
              </p>
            </div>
          )}

          {/* Add Folder Button */}
          <button
            onClick={handleAddFolder}
            className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-dashed border-black/10 bg-white/20 text-sm text-muted-text hover:text-neutral-ink hover:border-black/20 hover:bg-white/40 transition-colors w-full"
          >
            <Plus className="w-4 h-4" />
            Add Folder
          </button>
        </div>
      </section>

      {/* GitHub Connection */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">GitHub</h3>
        <div className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-black/5 bg-white/40">
          <Github className="w-4 h-4 text-muted-text shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-sm text-neutral-ink">Connect GitHub account</p>
            <p className="text-xs text-muted-text">Sync notes with a GitHub repository</p>
          </div>
          <span className="px-2 py-0.5 text-[10px] uppercase tracking-wider rounded-full bg-black/[0.04] text-muted-text">
            Coming soon
          </span>
        </div>
      </section>

      {/* Import Section */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Import</h3>
        <div className="space-y-2">
          {IMPORT_SOURCES.map((source) => (
            <div
              key={source.id}
              className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-black/5 bg-white/40"
            >
              <Upload className="w-4 h-4 text-muted-text shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-neutral-ink">{source.label}</p>
                <p className="text-xs text-muted-text">{source.description}</p>
              </div>
              <span className="px-2 py-0.5 text-[10px] uppercase tracking-wider rounded-full bg-black/[0.04] text-muted-text">
                Coming soon
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
