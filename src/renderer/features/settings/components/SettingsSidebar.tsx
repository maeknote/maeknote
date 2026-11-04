import type { ReactElement } from 'react'
import { Palette, FolderOpen, Package, CircleHelp } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useSettingsStore, useActivePage } from '../stores/settingsStore'
import type { SettingsPage } from '../types'

const MENU_ITEMS: { id: SettingsPage; label: string; icon: typeof Palette }[] = [
  { id: 'general', label: 'General', icon: Palette },
  { id: 'workspace', label: 'Workspace', icon: FolderOpen },
  { id: 'skills', label: 'Skills', icon: Package },
  { id: 'about', label: 'About', icon: CircleHelp }
]

export function SettingsSidebar(): ReactElement {
  const activePage = useActivePage()
  const setActivePage = useSettingsStore((s) => s.setActivePage)

  return (
    <div className="w-[min(200px,30%)] shrink-0 overflow-y-auto border-r border-[var(--glass-border)] py-4 px-3 flex flex-col">
      <p className="text-xs text-muted-text uppercase tracking-wider px-2 mb-2">Settings</p>
      <nav className="flex flex-col gap-0.5">
        {MENU_ITEMS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setActivePage(id)}
            aria-current={activePage === id ? 'page' : undefined}
            className={cn(
              'focus-ring-red flex items-center gap-2 px-2 py-1.5 rounded-lg text-sm transition-colors w-full text-left min-w-0',
              activePage === id
                ? 'bg-surface-overlay text-neutral-ink font-medium'
                : 'text-muted-text hover:text-neutral-ink hover:bg-surface-overlay'
            )}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}
