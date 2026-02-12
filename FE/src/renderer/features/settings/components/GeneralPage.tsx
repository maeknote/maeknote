import { useState, useRef } from 'react'
import { ChevronDown, Settings2 } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useToast } from '@renderer/shared/components/Toast'
import { FloatingMenu, MenuItem } from '@renderer/shared/components'
import { useSettingsStore, useAppSettings } from '../stores/settingsStore'
import { applyKeyColor } from '../hooks/useInitializeSettings'
import type { KeyColor } from '../types'
import { KEY_COLOR_PRESETS } from '../types'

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
  const updateKeyColor = useSettingsStore((s) => s.updateKeyColor)
  const { showToast } = useToast()

  // Key Color dropdown state
  const [isColorMenuOpen, setIsColorMenuOpen] = useState(false)
  const [colorMenuPosition, setColorMenuPosition] = useState<{ x: number; y: number } | null>(null)
  const colorButtonRef = useRef<HTMLButtonElement>(null)

  const handleThemeClick = (): void => {
    showToast('Dark mode coming soon', 'info')
  }

  const handleKeyColorChange = async (color: KeyColor): Promise<void> => {
    updateKeyColor(color)
    applyKeyColor(color)
    await window.api.setAppSettings({ keyColor: color })
    setIsColorMenuOpen(false)
  }

  const handleColorButtonClick = (): void => {
    if (colorButtonRef.current) {
      const rect = colorButtonRef.current.getBoundingClientRect()
      setColorMenuPosition({ x: rect.right - 160, y: rect.bottom })
      setIsColorMenuOpen(true)
    }
  }

  const selectedColorPreset = KEY_COLOR_PRESETS.find((p) => p.id === appSettings.keyColor)

  return (
    <div className="space-y-8">
      {/* Appearance Section */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-4">Appearance</h3>
        <div className="space-y-4">
          {/* Theme */}
          <div className="flex items-center justify-between">
            <span className="text-sm text-neutral-ink">Theme</span>
            <div className="flex items-center gap-2">
              <button
                onClick={handleThemeClick}
                className={cn(
                  'flex items-center justify-between gap-2 px-3 py-1.5 min-w-[140px]',
                  'rounded-lg text-sm border border-black/10 bg-white/50 text-neutral-ink',
                  'outline-none transition-colors opacity-50 cursor-not-allowed'
                )}
                disabled
              >
                <span>Light</span>
                <ChevronDown className="w-4 h-4 text-muted-text" />
              </button>
              <span className="text-xs text-muted-text">Coming soon</span>
            </div>
          </div>

          {/* Key Color */}
          <div className="flex items-center justify-between">
            <span className="text-sm text-neutral-ink">Key Color</span>
            <button
              ref={colorButtonRef}
              onClick={handleColorButtonClick}
              className={cn(
                'flex items-center justify-between gap-2 px-3 py-1.5 min-w-[140px]',
                'rounded-lg text-sm border border-black/10 bg-white/50 text-neutral-ink',
                'outline-none transition-colors hover:bg-white/70 cursor-pointer'
              )}
            >
              <div className="flex items-center gap-2">
                <span
                  className="w-4 h-4 rounded-full border border-black/10"
                  style={{ backgroundColor: selectedColorPreset?.value }}
                />
                <span>{selectedColorPreset?.label}</span>
              </div>
              <ChevronDown className={cn('w-4 h-4 text-muted-text transition-transform', isColorMenuOpen && 'rotate-180')} />
            </button>
          </div>
        </div>
      </section>

      {/* Key Color FloatingMenu */}
      <FloatingMenu
        isOpen={isColorMenuOpen}
        position={colorMenuPosition}
        onClose={() => setIsColorMenuOpen(false)}
        anchorRef={colorButtonRef}
        minWidth={160}
      >
        {KEY_COLOR_PRESETS.map((preset) => (
          <MenuItem
            key={preset.id}
            icon={
              <span
                className="w-4 h-4 rounded-full border border-black/10"
                style={{ backgroundColor: preset.value }}
              />
            }
            label={preset.label}
            selected={appSettings.keyColor === preset.id}
            onClick={() => handleKeyColorChange(preset.id)}
          />
        ))}
      </FloatingMenu>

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
