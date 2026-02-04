import { create } from 'zustand'
import { subscribeWithSelector } from 'zustand/middleware'
import type { SettingsPage } from '../types'
import type { ApiKeyMap } from '@shared/types'

interface SettingsState {
  isOpen: boolean
  activePage: SettingsPage
  apiKeys: ApiKeyMap
  isLoadingKeys: boolean

  openSettings: (page?: SettingsPage) => void
  closeSettings: () => void
  setActivePage: (page: SettingsPage) => void
  setApiKeys: (keys: ApiKeyMap) => void
  setApiKey: (provider: string, key: string) => void
  removeApiKey: (provider: string) => void
  setLoadingKeys: (loading: boolean) => void
}

export const useSettingsStore = create<SettingsState>()(
  subscribeWithSelector((set) => ({
    isOpen: false,
    activePage: 'general',
    apiKeys: {},
    isLoadingKeys: false,

    openSettings: (page?: SettingsPage) => set({ isOpen: true, activePage: page ?? 'general' }),
    closeSettings: () => set({ isOpen: false }),
    setActivePage: (page) => set({ activePage: page }),
    setApiKeys: (keys) => set({ apiKeys: keys }),
    setApiKey: (provider, key) =>
      set((s) => ({ apiKeys: { ...s.apiKeys, [provider]: key } })),
    removeApiKey: (provider) =>
      set((s) => {
        const next = { ...s.apiKeys }
        delete next[provider as keyof typeof next]
        return { apiKeys: next }
      }),
    setLoadingKeys: (loading) => set({ isLoadingKeys: loading }),
  }))
)

// Selector hooks
export const useSettingsOpen = (): boolean => useSettingsStore((s) => s.isOpen)
export const useActivePage = (): SettingsPage => useSettingsStore((s) => s.activePage)
export const useApiKeys = (): ApiKeyMap => useSettingsStore((s) => s.apiKeys)
export const useIsLoadingKeys = (): boolean => useSettingsStore((s) => s.isLoadingKeys)
