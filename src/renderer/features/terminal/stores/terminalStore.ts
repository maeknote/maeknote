import { create } from 'zustand'

interface TerminalState {
  terminalId: string | null
  isConnected: boolean
  shell: string | null
  hasBeenActivated: boolean
  portalTarget: HTMLElement | null
}

interface TerminalActions {
  setTerminal: (terminalId: string, shell: string) => void
  setDisconnected: () => void
  reset: () => void
  setActivated: () => void
  setPortalTarget: (target: HTMLElement | null) => void
}

export const useTerminalStore = create<TerminalState & TerminalActions>((set) => ({
  terminalId: null,
  isConnected: false,
  shell: null,
  hasBeenActivated: false,
  portalTarget: null,

  setTerminal: (terminalId, shell) => set({ terminalId, isConnected: true, shell }),
  setDisconnected: () => set({ isConnected: false }),
  reset: () => set({ terminalId: null, isConnected: false, shell: null }),
  setActivated: () => set((s) => (s.hasBeenActivated ? s : { hasBeenActivated: true })),
  setPortalTarget: (target) => set({ portalTarget: target })
}))

// Selector hooks
export const useTerminalId = (): string | null => useTerminalStore((s) => s.terminalId)
export const useIsTerminalConnected = (): boolean => useTerminalStore((s) => s.isConnected)
