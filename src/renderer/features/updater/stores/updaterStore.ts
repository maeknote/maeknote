import { create } from 'zustand'
import type { PersistedUpdateState, UpdateLifecycleStatus } from '@shared/types'
import { DEFAULT_PERSISTED_UPDATE_STATE } from '@shared/types'

interface UpdaterState extends PersistedUpdateState {
  hiddenForSession: boolean
  hydrated: boolean
  actionPending: boolean
  setHydrated: (value: boolean) => void
  applyPersistedState: (state: PersistedUpdateState) => void
  patchLocal: (patch: Partial<PersistedUpdateState>) => void
  setHiddenForSession: (value: boolean) => void
  setActionPending: (value: boolean) => void
  syncPatch: (patch: Partial<PersistedUpdateState>) => Promise<boolean>
  checkForUpdatesNow: () => Promise<void>
  deferUpdate: () => Promise<void>
  restartToUpdate: () => Promise<void>
}

export const useUpdaterStore = create<UpdaterState>()((set, get) => ({
  ...DEFAULT_PERSISTED_UPDATE_STATE,
  hiddenForSession: false,
  hydrated: false,
  actionPending: false,

  setHydrated: (value) => set({ hydrated: value }),
  applyPersistedState: (state) => set({ ...state }),
  patchLocal: (patch) => set({ ...patch }),
  setHiddenForSession: (value) => set({ hiddenForSession: value }),
  setActionPending: (value) => set({ actionPending: value }),

  syncPatch: async (patch) => {
    try {
      const result = await window.api.setUpdateState(patch)
      if (result.success) {
        set({ ...result.state })
        return true
      }
      return false
    } catch {
      return false
    }
  },

  checkForUpdatesNow: async () => {
    const { syncPatch, setActionPending } = get()
    setActionPending(true)
    await syncPatch({
      status: 'checking',
      userDecision: 'update-now',
      lastCheckedAt: Date.now(),
      lastError: null,
      bannerVisible: true,
    })

    try {
      const result = await window.api.checkForUpdates()
      if (result.status === 'available') {
        await syncPatch({
          status: 'available',
          targetVersion: result.version,
          userDecision: 'update-now',
          lastCheckedAt: Date.now(),
          lastError: null,
          bannerVisible: true,
        })
      } else if (result.status === 'not-available') {
        await syncPatch({
          status: 'up-to-date',
          targetVersion: null,
          userDecision: 'none',
          lastCheckedAt: Date.now(),
          lastError: null,
          bannerVisible: false,
        })
      } else {
        await syncPatch({
          status: 'error',
          userDecision: 'update-now',
          lastCheckedAt: Date.now(),
          lastError: result.error,
          bannerVisible: true,
        })
      }
    } catch {
      await syncPatch({
        status: 'error',
        userDecision: 'update-now',
        lastCheckedAt: Date.now(),
        lastError: 'Update check failed',
        bannerVisible: true,
      })
    } finally {
      setActionPending(false)
    }
  },

  deferUpdate: async () => {
    const deferredAt = Date.now()
    await get().syncPatch({
      userDecision: 'deferred',
      deferredAt,
      bannerVisible: false,
    })
    set({ hiddenForSession: true })
  },

  restartToUpdate: async () => {
    const { syncPatch, setActionPending } = get()
    setActionPending(true)
    await syncPatch({ userDecision: 'restart-now' })

    try {
      const result = await window.api.installUpdateNow()
      if (!result.success) {
        await syncPatch({
          status: 'error',
          lastError: result.error,
          bannerVisible: true,
        })
      }
    } catch {
      await syncPatch({
        status: 'error',
        lastError: 'Failed to install update',
        bannerVisible: true,
      })
    } finally {
      setActionPending(false)
    }
  },
}))

// Selector hooks
export const useUpdateStatus = (): UpdateLifecycleStatus => useUpdaterStore((s) => s.status)
export const useUpdateVersion = (): string | null => useUpdaterStore((s) => s.targetVersion)
export const useUpdateError = (): string | null => useUpdaterStore((s) => s.lastError)
