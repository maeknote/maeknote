import { create } from 'zustand'

interface DevDashboardState {
  isOpen: boolean
  openDashboard: () => void
  closeDashboard: () => void
}

export const useDevDashboardStore = create<DevDashboardState>()((set) => ({
  isOpen: false,
  openDashboard: () => set({ isOpen: true }),
  closeDashboard: () => set({ isOpen: false }),
}))

export const useDevDashboardOpen = (): boolean => useDevDashboardStore((s) => s.isOpen)
