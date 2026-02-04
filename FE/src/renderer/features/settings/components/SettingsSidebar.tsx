import { Settings, Cpu } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useSettingsStore, useActivePage } from '../stores/settingsStore'
import type { SettingsPage } from '../types'

const MENU_ITEMS: { id: SettingsPage; label: string; icon: typeof Settings }[] = [
  { id: 'general', label: 'General', icon: Settings },
  { id: 'models', label: 'Models', icon: Cpu },
]

export function SettingsSidebar() {
  const activePage = useActivePage()
  const setActivePage = useSettingsStore((s) => s.setActivePage)

  return (
    <div className="w-[200px] shrink-0 border-r border-white/30 py-4 px-3">
      <p className="text-xs text-muted-text uppercase tracking-wider px-2 mb-2">Settings</p>
      <nav className="flex flex-col gap-0.5">
        {MENU_ITEMS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setActivePage(id)}
            className={cn(
              'flex items-center gap-2 px-2 py-1.5 rounded-lg text-sm transition-colors w-full text-left',
              activePage === id
                ? 'bg-black/[0.06] text-neutral-ink font-medium'
                : 'text-muted-text hover:text-neutral-ink hover:bg-black/[0.03]'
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
