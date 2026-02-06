import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useSettingsStore, useSettingsOpen, useActivePage } from '../stores/settingsStore'
import { useApiKeys } from '../hooks/useApiKeys'
import { SettingsSidebar } from './SettingsSidebar'
import { GeneralPage } from './GeneralPage'
import { EditorPage } from './EditorPage'
import { IntelligencePage } from './IntelligencePage'
import { DataPage } from './DataPage'
import { KeybindingsPage } from './KeybindingsPage'
import { AboutPage } from './AboutPage'

const PAGE_TITLES: Record<string, string> = {
  general: 'General',
  editor: 'Editor',
  intelligence: 'Intelligence',
  data: 'Data',
  keybindings: 'Keybindings',
  about: 'About',
}

export function SettingsModal() {
  const isOpen = useSettingsOpen()
  const activePage = useActivePage()
  const closeSettings = useSettingsStore((s) => s.closeSettings)

  // Load API keys when modal opens
  useApiKeys()

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') closeSettings()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, closeSettings])

  if (!isOpen) return null

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeSettings()
      }}
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/20 backdrop-blur-sm" />

      {/* Modal panel */}
      <div className="relative w-[720px] h-[500px] flex overflow-hidden rounded-xl bg-white/70 backdrop-blur-xl border border-white/50 shadow-[0_8px_32px_rgba(0,0,0,0.12),0_2px_8px_rgba(0,0,0,0.06),inset_0_0_0_1px_rgba(255,255,255,0.6)]">
        {/* Left sidebar menu */}
        <SettingsSidebar />

        {/* Right content panel */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Header with close button */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-white/30">
            <h2 className="text-sm font-medium text-neutral-ink">{PAGE_TITLES[activePage]}</h2>
            <button
              onClick={closeSettings}
              className="w-6 h-6 flex items-center justify-center rounded-full text-muted-text hover:text-neutral-ink hover:bg-black/5 transition-colors"
              aria-label="Close settings"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Page content */}
          <div className="flex-1 overflow-y-auto px-6 py-4">
            {activePage === 'general' && <GeneralPage />}
            {activePage === 'editor' && <EditorPage />}
            {activePage === 'intelligence' && <IntelligencePage />}
            {activePage === 'data' && <DataPage />}
            {activePage === 'keybindings' && <KeybindingsPage />}
            {activePage === 'about' && <AboutPage />}
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
