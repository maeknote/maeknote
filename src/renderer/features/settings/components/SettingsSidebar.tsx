import type { ReactElement } from 'react'
import { Notebook, Palette, Brain, Bot, HardDrive, CircleHelp } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useSettingsStore, useActivePage } from '../stores/settingsStore'
import type { SettingsPage } from '../types'

const MENU_ITEMS: { id: SettingsPage; label: string; icon: typeof Palette }[] = [
  { id: 'maek-note', label: 'Maek Note', icon: Notebook },
  { id: 'general', label: 'General', icon: Palette },
  { id: 'intelligence', label: 'Intelligence', icon: Brain },
  { id: 'agent-tools', label: 'Agent Tools', icon: Bot },
  { id: 'data', label: 'Data', icon: HardDrive },
  { id: 'about', label: 'About', icon: CircleHelp }
]

export function SettingsSidebar(): ReactElement {
  const activePage = useActivePage()
  const setActivePage = useSettingsStore((s) => s.setActivePage)

  return (
    <div className="w-[200px] shrink-0 border-r border-[var(--glass-border)] py-4 px-3 flex flex-col">
      <p className="text-xs text-muted-text uppercase tracking-wider px-2 mb-2">Settings</p>
      <nav className="flex flex-col gap-0.5">
        {MENU_ITEMS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setActivePage(id)}
            className={cn(
              'flex items-center gap-2 px-2 py-1.5 rounded-lg text-sm transition-colors w-full text-left',
              activePage === id
                ? 'bg-surface-overlay text-neutral-ink font-medium'
                : 'text-muted-text hover:text-neutral-ink hover:bg-surface-overlay'
            )}
          >
            <Icon className="w-4 h-4" />
            {label}
          </button>
        ))}
      </nav>
    </div>
  )
}
