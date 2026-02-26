import { create } from 'zustand'

type UpdateStatus = 'idle' | 'checking' | 'downloading' | 'downloaded' | 'up-to-date' | 'error'

interface UpdaterState {
  status: UpdateStatus
  version: string | null
  error: string | null

  setChecking: () => void
  setDownloading: (version: string) => void
  setDownloaded: (version: string) => void
  setUpToDate: () => void
  setError: (message: string) => void
}

export const useUpdaterStore = create<UpdaterState>()((set) => ({
  status: 'idle',
  version: null,
  error: null,

  setChecking: () => set({ status: 'checking', version: null, error: null }),
  setDownloading: (version) => set({ status: 'downloading', version, error: null }),
  setDownloaded: (version) => set({ status: 'downloaded', version, error: null }),
  setUpToDate: () => set({ status: 'up-to-date', version: null, error: null }),
  setError: (message) => set({ status: 'error', error: message }),
}))

// Selector hooks
export const useUpdateStatus = (): UpdateStatus => useUpdaterStore((s) => s.status)
export const useUpdateVersion = (): string | null => useUpdaterStore((s) => s.version)
export const useUpdateError = (): string | null => useUpdaterStore((s) => s.error)
