import { create } from 'zustand'

type DashboardTab = 'design-system' | 'dark-mode'

interface DashboardState {
  isOpen: boolean
  activeTab: DashboardTab
  openDashboard: () => void
  closeDashboard: () => void
  setActiveTab: (tab: DashboardTab) => void
}

export const useDashboardStore = create<DashboardState>()((set) => ({
  isOpen: false,
  activeTab: 'design-system',
  openDashboard: () => set({ isOpen: true }),
  closeDashboard: () => set({ isOpen: false }),
  setActiveTab: (tab) => set({ activeTab: tab })
}))

export const useDashboardOpen = (): boolean => useDashboardStore((s) => s.isOpen)
