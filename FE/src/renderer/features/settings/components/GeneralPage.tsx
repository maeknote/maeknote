import { Monitor, Sun, Moon, Settings2 } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useToast } from '@renderer/shared/components/Toast'
import { useSettingsStore, useAppSettings } from '../stores/settingsStore'
import type { ThemeMode, KeyColor } from '../types'
import { KEY_COLOR_PRESETS } from '../types'

// Theme options
const THEME_OPTIONS: { id: ThemeMode; label: string; icon: typeof Sun }[] = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'system', label: 'System', icon: Monitor },
]

// Keybindings reference
const KEYBINDINGS = [
  {
    category: 'File',
    bindings: [
      { keys: '⌘ S', action: 'Save current note' },
      { keys: '⌘ N', action: 'Create new note' },
      { keys: '⌘ O', action: 'Open file picker' },
      { keys: '⌘ W', action: 'Close current tab' },
    ],
  },
  {
    category: 'Editor',
    bindings: [
      { keys: '⌘ B', action: 'Bold' },
      { keys: '⌘ I', action: 'Italic' },
      { keys: '⌘ Z', action: 'Undo' },
      { keys: '⌘ ⇧ Z', action: 'Redo' },
    ],
  },
  {
    category: 'Navigation',
    bindings: [
      { keys: '⌘ 1-9', action: 'Switch to tab' },
      { keys: '⌘ [', action: 'Toggle left sidebar' },
      { keys: '⌘ ]', action: 'Toggle right sidebar' },
    ],
  },
]

export function GeneralPage() {
  const appSettings = useAppSettings()
  const updateTheme = useSettingsStore((s) => s.updateTheme)
  const updateKeyColor = useSettingsStore((s) => s.updateKeyColor)
  const { showToast } = useToast()

  const handleThemeChange = (theme: ThemeMode) => {
    updateTheme(theme)
    // Apply theme immediately
    applyTheme(theme)
    // TODO: Persist to electron-store via IPC
  }

  const handleKeyColorChange = (color: KeyColor) => {
    updateKeyColor(color)
    // Apply key color immediately
    applyKeyColor(color)
    // TODO: Persist to electron-store via IPC
  }

  return (
    <div className="space-y-8">
      {/* Theme Section */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Theme</h3>
        <div className="flex gap-2">
          {THEME_OPTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => handleThemeChange(id)}
              className={cn(
                'flex items-center gap-2 px-3 py-2 rounded-lg text-sm border transition-colors',
                appSettings.theme === id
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

      {/* Key Color Section */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Accent Color</h3>
        <div className="flex gap-2">
          {KEY_COLOR_PRESETS.map((preset) => (
            <button
              key={preset.id}
              onClick={() => handleKeyColorChange(preset.id)}
              className={cn(
                'w-8 h-8 rounded-full border-2 transition-all',
                appSettings.keyColor === preset.id
                  ? 'border-neutral-ink scale-110'
                  : 'border-transparent hover:scale-105'
              )}
              style={{ backgroundColor: preset.value }}
              title={preset.label}
              aria-label={`Select ${preset.label} accent color`}
            />
          ))}
        </div>
      </section>

      {/* Divider */}
      <hr className="border-black/5" />

      {/* Editor Section */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Editor</h3>
        <div className="space-y-4">
          {/* Font Family */}
          <div className="flex items-center justify-between">
            <span className="text-sm text-neutral-ink">Font</span>
            <div className="flex items-center gap-2">
              <select
                className="px-3 py-1.5 rounded-lg text-sm border border-black/10 bg-white/50 text-neutral-ink outline-none opacity-50 cursor-not-allowed"
                value={appSettings.editor.fontFamily}
                disabled
              >
                <option value="Inter">Inter</option>
                <option value="JetBrains Mono">JetBrains Mono</option>
                <option value="Georgia">Georgia</option>
                <option value="Merriweather">Merriweather</option>
                <option value="Source Sans Pro">Source Sans Pro</option>
              </select>
              <span className="text-xs text-muted-text">Coming soon</span>
            </div>
          </div>

          {/* Font Size */}
          <div className="flex items-center justify-between">
            <span className="text-sm text-neutral-ink">Size</span>
            <div className="flex items-center gap-2">
              <select
                className="px-3 py-1.5 rounded-lg text-sm border border-black/10 bg-white/50 text-neutral-ink outline-none opacity-50 cursor-not-allowed"
                value={appSettings.editor.fontSize}
                disabled
              >
                <option value={12}>12px</option>
                <option value={13}>13px</option>
                <option value={14}>14px</option>
                <option value={15}>15px</option>
                <option value={16}>16px</option>
              </select>
              <span className="text-xs text-muted-text">Coming soon</span>
            </div>
          </div>

          {/* Line Spacing */}
          <div className="flex items-center justify-between">
            <span className="text-sm text-neutral-ink">Line Spacing</span>
            <div className="flex items-center gap-2">
              <select
                className="px-3 py-1.5 rounded-lg text-sm border border-black/10 bg-white/50 text-neutral-ink outline-none opacity-50 cursor-not-allowed"
                value={appSettings.editor.lineSpacing}
                disabled
              >
                <option value={1.0}>1.0</option>
                <option value={1.25}>1.25</option>
                <option value={1.5}>1.5</option>
                <option value={1.75}>1.75</option>
                <option value={2.0}>2.0</option>
              </select>
              <span className="text-xs text-muted-text">Coming soon</span>
            </div>
          </div>
        </div>
      </section>

      {/* Divider */}
      <hr className="border-black/5" />

      {/* Keybindings Section */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs text-muted-text uppercase tracking-wider">Keybindings</h3>
          <button
            className="flex items-center gap-1.5 px-2 py-1 rounded text-xs text-muted-text hover:text-neutral-ink hover:bg-black/[0.03] transition-colors"
            onClick={() => showToast('Custom keybindings coming soon', 'info')}
          >
            <Settings2 className="w-3 h-3" />
            Customize
          </button>
        </div>

        <div className="space-y-4">
          {KEYBINDINGS.map(({ category, bindings }) => (
            <div key={category}>
              <p className="text-xs text-muted-text mb-2">{category}</p>
              <div className="rounded-lg border border-black/5 bg-white/40 divide-y divide-black/5">
                {bindings.map(({ keys, action }) => (
                  <div key={keys} className="flex items-center justify-between px-3 py-2">
                    <span className="text-sm text-neutral-ink">{action}</span>
                    <kbd className="px-2 py-0.5 text-xs font-mono rounded bg-black/[0.04] text-muted-text border border-black/5">
                      {keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

// Helper function to apply theme
function applyTheme(theme: ThemeMode) {
  const root = document.documentElement
  const isDark =
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)

  root.classList.toggle('dark', isDark)
}

// Helper function to apply key color
function applyKeyColor(colorId: KeyColor) {
  const preset = KEY_COLOR_PRESETS.find((p) => p.id === colorId)
  if (!preset) return

  const root = document.documentElement
  root.style.setProperty('--color-swiss-red', preset.value)
  root.style.setProperty('--color-swiss-red-hover', preset.hoverValue)
}
