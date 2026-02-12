import { useEffect } from 'react'
import { useSettingsStore } from '../stores/settingsStore'
import type { KeyColor } from '../types'
import { KEY_COLOR_PRESETS } from '../types'

/**
 * Apply key color to CSS variables
 */
export function applyKeyColor(colorId: KeyColor): void {
  const preset = KEY_COLOR_PRESETS.find((p) => p.id === colorId)
  if (!preset) return

  const root = document.documentElement
  root.style.setProperty('--color-swiss-red', preset.value)
  root.style.setProperty('--color-swiss-red-hover', preset.hoverValue)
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

  useEffect(() => {
    async function loadSettings(): Promise<void> {
      setLoadingSettings(true)
      try {
        const result = await window.api.getAppSettings()
        if (result.success) {
          setAppSettings(result.settings)
          applyKeyColor(result.settings.keyColor)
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

    loadSettings()
    loadWorkspaces()
  }, [setAppSettings, setLoadingSettings, setMaekWorkspaces, setLoadingWorkspaces])
}
