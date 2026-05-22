import { useEffect } from 'react'
import { useSettingsStore } from '../stores/settingsStore'
import { useChatStore } from '../../chat/stores/chatStore'
import { ALL_MODELS } from '@shared/ai-models'
import type { KeyColor, FontFamily, ThemeMode } from '../types'
import {
  KEY_COLOR_PRESETS,
  FONT_PRESETS,
  FONT_SIZE_MIN,
  FONT_SIZE_MAX,
  LINE_SPACING_MIN,
  LINE_SPACING_MAX
} from '../types'

/**
 * Apply theme to document element
 * Returns the resolved theme ('light' | 'dark')
 */
export function applyTheme(mode: ThemeMode): 'light' | 'dark' {
  let resolved: 'light' | 'dark'
  if (mode === 'system') {
    resolved = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  } else {
    resolved = mode
  }
  if (resolved === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark')
  } else {
    document.documentElement.removeAttribute('data-theme')
  }
  return resolved
}

/**
 * Apply key color to CSS variables
 */
export function applyKeyColor(colorId: KeyColor): void {
  const preset = KEY_COLOR_PRESETS.find((p) => p.id === colorId)
  if (!preset) return

  const root = document.documentElement
  root.style.setProperty('--color-maek-red', preset.value)
  root.style.setProperty('--color-maek-red-hover', preset.hoverValue)
}

/**
 * Apply font family to CSS variables
 * Accepts string for compatibility with IPC data
 */
export function applyFontFamily(fontId: FontFamily | string): void {
  const preset = FONT_PRESETS.find((p) => p.id === fontId)
  if (!preset) return
  document.documentElement.style.setProperty('--font-editor', preset.value)
}

/**
 * Apply font size to CSS variables
 * Validates within allowed range (12-18px)
 */
export function applyFontSize(size: number): void {
  const clampedSize = Math.max(FONT_SIZE_MIN, Math.min(FONT_SIZE_MAX, size))
  document.documentElement.style.setProperty('--font-editor-size', `${clampedSize}px`)
}

/**
 * Apply line spacing to CSS variables
 * Validates within allowed range (1.0-2.0)
 */
export function applyLineSpacing(spacing: number): void {
  const clampedSpacing = Math.max(LINE_SPACING_MIN, Math.min(LINE_SPACING_MAX, spacing))
  document.documentElement.style.setProperty('--line-spacing-editor', String(clampedSpacing))
}

/**
 * Apply all editor settings (used during initialization)
 * Accepts IPC-compatible types
 */
export function applyEditorSettings(settings: {
  fontFamily: string
  fontSize: number
  lineSpacing: number
}): void {
  applyFontFamily(settings.fontFamily)
  applyFontSize(settings.fontSize)
  applyLineSpacing(settings.lineSpacing)
}

/**
 * Hook to initialize settings from electron-store on app startup.
 * Should be called once in App.tsx.
 */
export function useInitializeSettings(): void {
  const setAppSettings = useSettingsStore((s) => s.setAppSettings)
  const setLoadingSettings = useSettingsStore((s) => s.setLoadingSettings)
  const setMaekWorkspaces = useSettingsStore((s) => s.setMaekWorkspaces)
  const setLoadingWorkspaces = useSettingsStore((s) => s.setLoadingWorkspaces)
  const setApiKeys = useSettingsStore((s) => s.setApiKeys)
  const setLoadingKeys = useSettingsStore((s) => s.setLoadingKeys)

  useEffect(() => {
    async function loadSettings(): Promise<void> {
      setLoadingSettings(true)
      try {
        const result = await window.api.getAppSettings()
        if (result.success) {
          // Cast fontFamily to local type, fontSize and lineSpacing are already numbers
          const settings = result.settings
          setAppSettings({
            ...settings,
            editor: {
              fontFamily: settings.editor.fontFamily as FontFamily,
              fontSize: settings.editor.fontSize,
              lineSpacing: settings.editor.lineSpacing
            }
          })
          applyTheme(settings.theme)
          applyKeyColor(settings.keyColor)
          applyEditorSettings(settings.editor)

          // Sync default model to chat store (validate it still exists)
          if (settings.defaultModel && ALL_MODELS.some((m) => m.id === settings.defaultModel)) {
            useChatStore.getState().setModel(settings.defaultModel)
          }
        }
      } catch (err) {
        console.error('Failed to load app settings:', err)
      } finally {
        setLoadingSettings(false)
      }
    }

    async function loadWorkspaces(): Promise<void> {
      setLoadingWorkspaces(true)
      try {
        const result = await window.api.getWorkspaces()
        if (result.success) {
          setMaekWorkspaces(result.workspaces)
        }
      } catch (err) {
        console.error('Failed to load workspaces:', err)
      } finally {
        setLoadingWorkspaces(false)
      }
    }

    async function loadApiKeys(): Promise<void> {
      setLoadingKeys(true)
      try {
        const result = await window.api.getApiKeys()
        if (result.success) {
          setApiKeys(result.keys)
        }
      } catch (err) {
        console.error('Failed to load API keys:', err)
      } finally {
        setLoadingKeys(false)
      }
    }

    loadSettings()
    loadWorkspaces()
    loadApiKeys()

    // Listen for OS theme changes (for 'system' mode)
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const handleSystemThemeChange = (): void => {
      const theme = useSettingsStore.getState().appSettings.theme
      if (theme === 'system') {
        applyTheme('system')
      }
    }
    mediaQuery.addEventListener('change', handleSystemThemeChange)
    return () => mediaQuery.removeEventListener('change', handleSystemThemeChange)
  }, [
    setAppSettings,
    setLoadingSettings,
    setMaekWorkspaces,
    setLoadingWorkspaces,
    setApiKeys,
    setLoadingKeys
  ])
}
