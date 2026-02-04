import { FolderOpen, Github, Download, Upload } from 'lucide-react'

export function DataPage() {
  return (
    <div className="space-y-6">
      {/* Workspace */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Workspace</h3>
        <div className="space-y-2">
          <div className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-black/5 bg-white/40">
            <FolderOpen className="w-4 h-4 text-muted-text shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-sm text-neutral-ink truncate">Current workspace folder</p>
              <p className="text-xs text-muted-text">Manage your working directory</p>
            </div>
            <button
              className="px-3 py-1 text-xs rounded-md border border-black/10 text-muted-text hover:text-neutral-ink hover:bg-black/[0.03] transition-colors"
              disabled
            >
              Change
            </button>
          </div>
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

      {/* Import / Export */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Import & Export</h3>
        <div className="space-y-2">
          <div className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-black/5 bg-white/40">
            <Upload className="w-4 h-4 text-muted-text shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-sm text-neutral-ink">Import notes</p>
              <p className="text-xs text-muted-text">Import from Markdown or other formats</p>
            </div>
            <span className="px-2 py-0.5 text-[10px] uppercase tracking-wider rounded-full bg-black/[0.04] text-muted-text">
              Coming soon
            </span>
          </div>
          <div className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-black/5 bg-white/40">
            <Download className="w-4 h-4 text-muted-text shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-sm text-neutral-ink">Export notes</p>
              <p className="text-xs text-muted-text">Export to PDF, Markdown, or HTML</p>
            </div>
            <span className="px-2 py-0.5 text-[10px] uppercase tracking-wider rounded-full bg-black/[0.04] text-muted-text">
              Coming soon
            </span>
          </div>
        </div>
      </section>
    </div>
  )
}
