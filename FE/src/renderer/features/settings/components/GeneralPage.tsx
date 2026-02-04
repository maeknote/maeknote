import { Monitor, Sun, Moon } from 'lucide-react'
import { cn } from '@renderer/lib/utils'

const THEME_OPTIONS = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'system', label: 'System', icon: Monitor },
] as const

export function GeneralPage() {
  return (
    <div className="space-y-6">
      {/* Theme */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Theme</h3>
        <div className="flex gap-2">
          {THEME_OPTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={cn(
                'flex items-center gap-2 px-3 py-2 rounded-lg text-sm border transition-colors',
                id === 'light'
                  ? 'border-neutral-ink/20 bg-black/[0.04] text-neutral-ink font-medium'
                  : 'border-transparent text-muted-text hover:bg-black/[0.03] hover:text-neutral-ink'
              )}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* Font Size */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Font Size</h3>
        <div className="flex items-center gap-3">
          <select
            className="px-3 py-1.5 rounded-lg text-sm border border-black/10 bg-white/50 text-neutral-ink outline-none"
            defaultValue="14"
            disabled
          >
            <option value="12">12px</option>
            <option value="13">13px</option>
            <option value="14">14px</option>
            <option value="15">15px</option>
            <option value="16">16px</option>
          </select>
          <span className="text-xs text-muted-text">Coming soon</span>
        </div>
      </section>

      {/* Language */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Language</h3>
        <div className="flex items-center gap-3">
          <select
            className="px-3 py-1.5 rounded-lg text-sm border border-black/10 bg-white/50 text-neutral-ink outline-none"
            defaultValue="en"
            disabled
          >
            <option value="en">English</option>
            <option value="ko">한국어</option>
          </select>
          <span className="text-xs text-muted-text">Coming soon</span>
        </div>
      </section>
    </div>
  )
}
