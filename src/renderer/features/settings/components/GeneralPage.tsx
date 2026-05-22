import { useState, useRef } from 'react'
import { ChevronDown, ChevronUp, Settings2, Plus } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useToast } from '@renderer/shared/components/Toast'
import { FloatingMenu, MenuItem, MenuSeparator } from '@renderer/shared/components'
import { useSettingsStore, useAppSettings } from '../stores/settingsStore'
import {
  applyTheme,
  applyKeyColor,
  applyFontFamily,
  applyFontSize,
  applyLineSpacing
} from '../hooks/useInitializeSettings'
import type { KeyColor, FontFamily, ThemeMode } from '../types'
import {
  KEY_COLOR_PRESETS,
  FONT_PRESETS,
  FONT_SIZE_MIN,
  FONT_SIZE_MAX,
  FONT_SIZE_STEP,
  LINE_SPACING_MIN,
  LINE_SPACING_MAX,
  LINE_SPACING_STEP
} from '../types'

// Theme options
const THEME_OPTIONS: { id: ThemeMode; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' }
]

// Keybindings reference
const KEYBINDINGS = [
  {
    category: 'File',
    bindings: [
      { keys: '⌘ S', action: 'Save current note' },
      { keys: '⌘ N', action: 'Create new note' },
      { keys: '⌘ P', action: 'Search notes by title' },
      { keys: '⌘ W', action: 'Close current tab' },
      { keys: '⌘ ⇧ T', action: 'Reopen last closed tab' }
    ]
  },
  {
    category: 'Editor',
    bindings: [
      { keys: '⌘ B', action: 'Bold' },
      { keys: '⌘ I', action: 'Italic' },
      { keys: '⌘ U', action: 'Underline' },
      { keys: '⌘ ⇧ X', action: 'Strikethrough' },
      { keys: '⌘ Z', action: 'Undo' },
      { keys: '⌘ ⇧ Z', action: 'Redo' }
    ]
  },
  {
    category: 'Navigation',
    bindings: [
      { keys: '⌘ 1-9', action: 'Switch to tab' },
      { keys: '⌘ [', action: 'Toggle left sidebar' },
      { keys: '⌘ ]', action: 'Toggle right sidebar' }
    ]
  },
  {
    category: 'Explorer',
    bindings: [
      { keys: '⌘ C', action: 'Copy file' },
      { keys: '⌘ V', action: 'Paste file' }
    ]
  }
]

export function GeneralPage() {
  const appSettings = useAppSettings()
  const updateTheme = useSettingsStore((s) => s.updateTheme)
  const updateKeyColor = useSettingsStore((s) => s.updateKeyColor)
  const updateEditorSettings = useSettingsStore((s) => s.updateEditorSettings)
  const { showToast } = useToast()

  // Theme dropdown state
  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false)
  const [themeMenuPosition, setThemeMenuPosition] = useState<{ x: number; y: number } | null>(null)
  const themeButtonRef = useRef<HTMLButtonElement>(null)

  // Key Color dropdown state
  const [isColorMenuOpen, setIsColorMenuOpen] = useState(false)
  const [colorMenuPosition, setColorMenuPosition] = useState<{ x: number; y: number } | null>(null)
  const colorButtonRef = useRef<HTMLButtonElement>(null)

  // Font menu state
  const [isFontMenuOpen, setIsFontMenuOpen] = useState(false)
  const [fontMenuPosition, setFontMenuPosition] = useState<{ x: number; y: number } | null>(null)
  const fontButtonRef = useRef<HTMLButtonElement>(null)

  const handleThemeButtonClick = (): void => {
    if (themeButtonRef.current) {
      const rect = themeButtonRef.current.getBoundingClientRect()
      setThemeMenuPosition({ x: rect.right - 160, y: rect.bottom })
      setIsThemeMenuOpen(true)
    }
  }

  const handleThemeChange = async (theme: ThemeMode): Promise<void> => {
    updateTheme(theme)
    applyTheme(theme)
    await window.api.setAppSettings({ theme })
    setIsThemeMenuOpen(false)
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

  // === Font Handlers ===
  const handleFontChange = async (fontId: FontFamily): Promise<void> => {
    updateEditorSettings({ fontFamily: fontId })
    applyFontFamily(fontId)
    await window.api.setAppSettings({ editor: { ...appSettings.editor, fontFamily: fontId } })
    setIsFontMenuOpen(false)
  }

  const handleFontButtonClick = (): void => {
    if (fontButtonRef.current) {
      const rect = fontButtonRef.current.getBoundingClientRect()
      setFontMenuPosition({ x: rect.right - 180, y: rect.bottom })
      setIsFontMenuOpen(true)
    }
  }

  const handleAddCustomFont = (): void => {
    showToast('Custom fonts coming soon', 'info')
    setIsFontMenuOpen(false)
  }

  // === Size Handlers ===
  const handleSizeSliderChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const size = parseFloat(e.target.value)
    updateEditorSettings({ fontSize: size })
    applyFontSize(size)
  }

  const handleSizeSliderCommit = async (): Promise<void> => {
    await window.api.setAppSettings({
      editor: { ...appSettings.editor, fontSize: appSettings.editor.fontSize }
    })
  }

  const handleSizeStep = async (delta: number): Promise<void> => {
    const newSize = Math.round((appSettings.editor.fontSize + delta) * 10) / 10
    const clampedSize = Math.max(FONT_SIZE_MIN, Math.min(FONT_SIZE_MAX, newSize))
    updateEditorSettings({ fontSize: clampedSize })
    applyFontSize(clampedSize)
    await window.api.setAppSettings({ editor: { ...appSettings.editor, fontSize: clampedSize } })
  }

  // === Line Spacing Handlers ===
  const handleSpacingSliderChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const spacing = parseFloat(e.target.value)
    updateEditorSettings({ lineSpacing: spacing })
    applyLineSpacing(spacing)
  }

  const handleSpacingSliderCommit = async (): Promise<void> => {
    await window.api.setAppSettings({
      editor: { ...appSettings.editor, lineSpacing: appSettings.editor.lineSpacing }
    })
  }

  const handleSpacingStep = async (delta: number): Promise<void> => {
    const newSpacing = Math.round((appSettings.editor.lineSpacing + delta) * 10) / 10
    const clampedSpacing = Math.max(LINE_SPACING_MIN, Math.min(LINE_SPACING_MAX, newSpacing))
    updateEditorSettings({ lineSpacing: clampedSpacing })
    applyLineSpacing(clampedSpacing)
    await window.api.setAppSettings({
      editor: { ...appSettings.editor, lineSpacing: clampedSpacing }
    })
  }

  // Preset lookups
  const selectedColorPreset = KEY_COLOR_PRESETS.find((p) => p.id === appSettings.keyColor)
  const selectedFontPreset = FONT_PRESETS.find((p) => p.id === appSettings.editor.fontFamily)

  return (
    <div className="space-y-8">
      {/* Appearance Section */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-4">Appearance</h3>
        <div className="space-y-4">
          {/* Theme */}
          <div className="flex items-center justify-between">
            <span className="text-sm text-neutral-ink">Theme</span>
            <button
              ref={themeButtonRef}
              onClick={handleThemeButtonClick}
              className={cn(
                'flex items-center justify-between gap-2 px-3 py-1.5 min-w-[140px]',
                'rounded-lg text-sm border border-[var(--color-input-border)] bg-[var(--color-input-bg)] text-neutral-ink',
                'outline-none transition-colors hover:bg-[var(--color-overlay-bg-strong)] cursor-pointer'
              )}
            >
              <span>
                {THEME_OPTIONS.find((o) => o.id === appSettings.theme)?.label ?? 'System'}
              </span>
              <ChevronDown
                className={cn(
                  'w-4 h-4 text-muted-text transition-transform',
                  isThemeMenuOpen && 'rotate-180'
                )}
              />
            </button>
          </div>

          {/* Key Color */}
          <div className="flex items-center justify-between">
            <span className="text-sm text-neutral-ink">Key Color</span>
            <button
              ref={colorButtonRef}
              onClick={handleColorButtonClick}
              className={cn(
                'flex items-center justify-between gap-2 px-3 py-1.5 min-w-[140px]',
                'rounded-lg text-sm border border-[var(--color-input-border)] bg-[var(--color-input-bg)] text-neutral-ink',
                'outline-none transition-colors hover:bg-[var(--color-overlay-bg-strong)] cursor-pointer'
              )}
            >
              <div className="flex items-center gap-2">
                <span
                  className="w-4 h-4 rounded-full border border-[var(--color-input-border)]"
                  style={{ backgroundColor: selectedColorPreset?.value }}
                />
                <span>{selectedColorPreset?.label}</span>
              </div>
              <ChevronDown
                className={cn(
                  'w-4 h-4 text-muted-text transition-transform',
                  isColorMenuOpen && 'rotate-180'
                )}
              />
            </button>
          </div>
        </div>
      </section>

      {/* Theme FloatingMenu */}
      <FloatingMenu
        isOpen={isThemeMenuOpen}
        position={themeMenuPosition}
        onClose={() => setIsThemeMenuOpen(false)}
        anchorRef={themeButtonRef}
        minWidth={160}
      >
        {THEME_OPTIONS.map((option) => (
          <MenuItem
            key={option.id}
            label={option.label}
            selected={appSettings.theme === option.id}
            onClick={() => handleThemeChange(option.id)}
          />
        ))}
      </FloatingMenu>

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
                style={{
                  display: 'block',
                  width: '6px',
                  height: '16px',
                  backgroundColor: preset.value,
                  borderRadius: '2px',
                  flexShrink: 0
                }}
              />
            }
            label={preset.label}
            selected={appSettings.keyColor === preset.id}
            onClick={() => handleKeyColorChange(preset.id)}
          />
        ))}
      </FloatingMenu>

      {/* Divider */}
      <hr className="border-[var(--color-border-subtle)]" />

      {/* Editor Section */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Editor</h3>
        <div className="space-y-4">
          {/* Font Family */}
          <div className="flex items-center justify-between">
            <span className="text-sm text-neutral-ink">Font</span>
            <button
              ref={fontButtonRef}
              onClick={handleFontButtonClick}
              className={cn(
                'flex items-center justify-between gap-2 px-3 py-1.5 min-w-[160px]',
                'rounded-lg text-sm border border-[var(--color-input-border)] bg-[var(--color-input-bg)] text-neutral-ink',
                'outline-none transition-colors hover:bg-[var(--color-overlay-bg-strong)] cursor-pointer'
              )}
              style={{ fontFamily: selectedFontPreset?.value }}
            >
              <span>{selectedFontPreset?.label ?? 'Inter'}</span>
              <ChevronDown
                className={cn(
                  'w-4 h-4 text-muted-text transition-transform',
                  isFontMenuOpen && 'rotate-180'
                )}
              />
            </button>
          </div>

          {/* Font Size - Slider with steppers */}
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-neutral-ink">Size</span>
            <div className="flex items-center gap-2 flex-1 max-w-[240px]">
              <input
                type="range"
                min={FONT_SIZE_MIN}
                max={FONT_SIZE_MAX}
                step={FONT_SIZE_STEP}
                value={appSettings.editor.fontSize}
                onChange={handleSizeSliderChange}
                onMouseUp={handleSizeSliderCommit}
                onTouchEnd={handleSizeSliderCommit}
                className="settings-slider flex-1"
              />
              <span className="text-sm text-muted-text w-14 text-right tabular-nums">
                {appSettings.editor.fontSize.toFixed(1)}px
              </span>
              <div className="flex flex-col">
                <button
                  onClick={() => handleSizeStep(FONT_SIZE_STEP)}
                  disabled={appSettings.editor.fontSize >= FONT_SIZE_MAX}
                  className="settings-stepper-btn"
                  aria-label="Increase font size"
                >
                  <ChevronUp className="w-3 h-3" />
                </button>
                <button
                  onClick={() => handleSizeStep(-FONT_SIZE_STEP)}
                  disabled={appSettings.editor.fontSize <= FONT_SIZE_MIN}
                  className="settings-stepper-btn"
                  aria-label="Decrease font size"
                >
                  <ChevronDown className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>

          {/* Line Spacing - Slider with steppers */}
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-neutral-ink">Line Spacing</span>
            <div className="flex items-center gap-2 flex-1 max-w-[240px]">
              <input
                type="range"
                min={LINE_SPACING_MIN}
                max={LINE_SPACING_MAX}
                step={LINE_SPACING_STEP}
                value={appSettings.editor.lineSpacing}
                onChange={handleSpacingSliderChange}
                onMouseUp={handleSpacingSliderCommit}
                onTouchEnd={handleSpacingSliderCommit}
                className="settings-slider flex-1"
              />
              <span className="text-sm text-muted-text w-14 text-right tabular-nums">
                {appSettings.editor.lineSpacing.toFixed(1)}
              </span>
              <div className="flex flex-col">
                <button
                  onClick={() => handleSpacingStep(LINE_SPACING_STEP)}
                  disabled={appSettings.editor.lineSpacing >= LINE_SPACING_MAX}
                  className="settings-stepper-btn"
                  aria-label="Increase line spacing"
                >
                  <ChevronUp className="w-3 h-3" />
                </button>
                <button
                  onClick={() => handleSpacingStep(-LINE_SPACING_STEP)}
                  disabled={appSettings.editor.lineSpacing <= LINE_SPACING_MIN}
                  className="settings-stepper-btn"
                  aria-label="Decrease line spacing"
                >
                  <ChevronDown className="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Font FloatingMenu */}
      <FloatingMenu
        isOpen={isFontMenuOpen}
        position={fontMenuPosition}
        onClose={() => setIsFontMenuOpen(false)}
        anchorRef={fontButtonRef}
        minWidth={180}
      >
        {FONT_PRESETS.map((preset) => (
          <MenuItem
            key={preset.id}
            label={preset.label}
            labelStyle={{ fontFamily: preset.value }}
            selected={appSettings.editor.fontFamily === preset.id}
            onClick={() => handleFontChange(preset.id)}
          />
        ))}
        <MenuSeparator />
        <MenuItem
          icon={<Plus className="w-4 h-4" />}
          label="Add Custom..."
          onClick={handleAddCustomFont}
        />
      </FloatingMenu>

      {/* Divider */}
      <hr className="border-[var(--color-border-subtle)]" />

      {/* Keybindings Section */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xs text-muted-text uppercase tracking-wider">Keybindings</h3>
          <button
            className="flex items-center gap-1.5 px-2 py-1 rounded text-xs text-muted-text hover:text-neutral-ink hover:bg-[var(--color-overlay-bg)] transition-colors"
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
              <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-input-bg)] divide-y divide-[var(--color-border-subtle)]">
                {bindings.map(({ keys, action }) => (
                  <div key={keys} className="flex items-center justify-between px-3 py-2">
                    <span className="text-sm text-neutral-ink">{action}</span>
                    <kbd className="px-2 py-0.5 text-xs font-mono rounded bg-[var(--color-overlay-bg)] text-muted-text border border-[var(--color-border-subtle)]">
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
