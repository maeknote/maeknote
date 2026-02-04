import { useEffect, useCallback } from 'react'
import { useSettingsStore } from '../stores/settingsStore'

export function useApiKeys() {
  const isOpen = useSettingsStore((s) => s.isOpen)
  const setApiKeys = useSettingsStore((s) => s.setApiKeys)
  const setLoadingKeys = useSettingsStore((s) => s.setLoadingKeys)

  // Load keys when modal opens
  useEffect(() => {
    if (!isOpen) return
    const loadKeys = async (): Promise<void> => {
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
    loadKeys()
  }, [isOpen, setApiKeys, setLoadingKeys])

  const saveApiKey = useCallback(async (provider: string, apiKey: string) => {
    const result = await window.api.setApiKey(provider, apiKey)
    if (result.success) {
      useSettingsStore.getState().setApiKey(provider, apiKey)
    }
    return result
  }, [])

  const deleteApiKey = useCallback(async (provider: string) => {
    const result = await window.api.deleteApiKey(provider)
    if (result.success) {
      useSettingsStore.getState().removeApiKey(provider)
    }
    return result
  }, [])

  return { saveApiKey, deleteApiKey }
}
