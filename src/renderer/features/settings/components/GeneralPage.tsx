import { useEffect, useState, useRef } from 'react'
import { Check, ChevronDown, ChevronUp, Monitor, Moon, Plus, Sun } from 'lucide-react'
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
const THEME_OPTIONS: { id: ThemeMode; label: string; icon: typeof Sun }[] = [
  { id: 'system', label: 'System', icon: Monitor },
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon }
]

// Keybindings reference
const KEYBINDINGS = [
  {
    category: 'File',
    bindings: [
      { keys: '⌘ S', action: 'Save current note' },
      { keys: '⌘ N', action: 'Create new note' },
      { keys: '⌘ P', action: 'Search notes by title' },
      { keys: '⌘ O', action: 'Search notes by title' },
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
      { keys: '⌘ F', action: 'Find in note or PDF' },
      { keys: '⌘ ⇧ X', action: 'Strikethrough' },
      { keys: '⌘ Z', action: 'Undo' },
      { keys: '⌘ ⇧ Z', action: 'Redo' }
    ]
  },
  {
    category: 'Navigation',
    bindings: [
      { keys: '⌘ 1-9', action: 'Switch to tab' },
      { keys: '⌘ [', action: 'Toggle left sidebar' }
    ]
  },
  {
    category: 'Explorer',
    bindings: [
      { keys: '⌘ C', action: 'Copy selected files' },
      { keys: '⌘ V', action: 'Paste files' },
      { keys: '⌘ D', action: 'Duplicate selected files (tree focused)' },
      { keys: 'Enter', action: 'Rename selected file' },
      { keys: '⌘ ⌫', action: 'Move selected files to Trash' },
      { keys: '⌘ Z', action: 'Undo file operation (tree focused)' },
      { keys: '⌘ ⇧ Z', action: 'Redo file operation (tree focused)' }
    ]
  }
]

export function GeneralPage() {
  const appSettings = useAppSettings()
  const updateTheme = useSettingsStore((s) => s.updateTheme)
  const updateKeyColor = useSettingsStore((s) => s.updateKeyColor)
  const updateEditorSettings = useSettingsStore((s) => s.updateEditorSettings)
  const { showToast } = useToast()
  const [confirmExternalLinks, setConfirmExternalLinks] = useState<boolean | null>(null)
  const [savingExternalLinks, setSavingExternalLinks] = useState(false)

  // The native link dialog can update this preference while settings are closed.
  useEffect(() => {
    let active = true
    void window.api
      .getAppSettings()
      .then((result) => {
        if (!active) return
        if (!result.success) throw new Error(result.error)
        setConfirmExternalLinks(result.settings.confirmExternalLinks !== false)
      })
      .catch(() => {
        if (active) showToast('Could not load the external link setting', 'error')
      })
    return () => {
      active = false
    }
  }, [showToast])

  const handleExternalLinksChange = async (): Promise<void> => {
    if (confirmExternalLinks === null || savingExternalLinks) return
    const next = !confirmExternalLinks
    setSavingExternalLinks(true)
    try {
      const result = await window.api.setAppSettings({ confirmExternalLinks: next })
      if (!result.success) throw new Error(result.error)
      setConfirmExternalLinks(next)
    } catch {
      showToast('Could not save the external link setting', 'error')
    } finally {
      setSavingExternalLinks(false)
    }
  }

  // Font menu state
  const [isFontMenuOpen, setIsFontMenuOpen] = useState(false)
  const [fontMenuPosition, setFontMenuPosition] = useState<{ x: number; y: number } | null>(null)
  const fontButtonRef = useRef<HTMLButtonElement>(null)

  const handleThemeChange = async (theme: ThemeMode): Promise<void> => {
    updateTheme(theme)
    applyTheme(theme)
    await window.api.setAppSettings({ theme })
  }

  const handleKeyColorChange = async (color: KeyColor): Promise<void> => {
    updateKeyColor(color)
    applyKeyColor(color)
    await window.api.setAppSettings({ keyColor: color })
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
  const selectedFontPreset = FONT_PRESETS.find((p) => p.id === appSettings.editor.fontFamily)

  return (
    <div className="space-y-8">
      {/* Appearance Section */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-4">Appearance</h3>
        <div className="space-y-5">
          {/* Theme */}
          <div>
            <p id="settings-theme-label" className="text-sm text-neutral-ink mb-2">
              Theme
            </p>
            <div role="group" aria-labelledby="settings-theme-label" className="flex gap-2">
              {THEME_OPTIONS.map(({ id, label, icon: Icon }) => {
                const selected = appSettings.theme === id
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => void handleThemeChange(id)}
                    className={cn(
                      'focus-ring-red flex min-w-0 flex-1 flex-col items-center gap-1.5 rounded-xl border py-3 text-sm transition-colors',
                      selected
                        ? 'border-maek-red bg-surface-overlay text-neutral-ink'
                        : 'border-[var(--color-input-border)] bg-[var(--color-input-bg)] text-muted-text hover:bg-surface-overlay hover:text-neutral-ink'
                    )}
                  >
                    <Icon className="h-[18px] w-[18px]" aria-hidden />
                    <span className="truncate">{label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Key Color */}
          <div>
            <p id="settings-key-color-label" className="text-sm text-neutral-ink mb-2">
              Key Color
            </p>
            <div
              role="group"
              aria-labelledby="settings-key-color-label"
              className="flex flex-wrap gap-3 p-1"
            >
              {KEY_COLOR_PRESETS.map((preset) => {
                const selected = appSettings.keyColor === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={selected}
                    aria-label={preset.label}
                    onClick={() => void handleKeyColorChange(preset.id)}
                    className="focus-ring-red flex h-8 w-8 items-center justify-center rounded-full transition-transform motion-safe:hover:scale-110"
                    style={{
                      backgroundColor: preset.value,
                      boxShadow: selected
                        ? `0 0 0 2px var(--color-background), 0 0 0 4px ${preset.value}`
                        : undefined
                    }}
                  >
                    {selected && <Check className="h-4 w-4 text-white" aria-hidden />}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </section>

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

      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">External links</h3>
        <div className="flex items-center justify-between gap-4">
          <div>
            <p id="settings-external-links-label" className="text-sm text-neutral-ink">
              Confirm before opening external links
            </p>
            <p id="settings-external-links-description" className="text-xs text-muted-text mt-1">
              Show the destination before opening a link in your browser or another app.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-labelledby="settings-external-links-label"
            aria-describedby="settings-external-links-description"
            aria-checked={confirmExternalLinks ?? true}
            disabled={confirmExternalLinks === null || savingExternalLinks}
            onClick={() => void handleExternalLinksChange()}
            className={cn(
              'focus-ring-red relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50',
              confirmExternalLinks !== false ? 'bg-maek-red' : 'bg-[var(--color-input-border)]'
            )}
          >
            <span
              className={cn(
                'absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform',
                confirmExternalLinks !== false && 'translate-x-4'
              )}
            />
          </button>
        </div>
      </section>

      <hr className="border-[var(--color-border-subtle)]" />

      {/* Keybindings Section */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Keybindings</h3>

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
