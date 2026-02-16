import { create } from 'zustand'

export type DevDashboardTab = 'config' | 'sqlite'

interface DevDashboardState {
  isOpen: boolean
  activeTab: DevDashboardTab
  openDashboard: () => void
  closeDashboard: () => void
  setActiveTab: (tab: DevDashboardTab) => void
}

export const useDevDashboardStore = create<DevDashboardState>()((set) => ({
  isOpen: false,
  activeTab: 'config',
  openDashboard: () => set({ isOpen: true }),
  closeDashboard: () => set({ isOpen: false }),
  setActiveTab: (tab) => set({ activeTab: tab }),
}))

export const useDevDashboardOpen = (): boolean => useDevDashboardStore((s) => s.isOpen)
