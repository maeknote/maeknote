import { create } from 'zustand'

interface TerminalState {
  terminalId: string | null
  isConnected: boolean
  shell: string | null
}

interface TerminalActions {
  setTerminal: (terminalId: string, shell: string) => void
  setDisconnected: () => void
  reset: () => void
}

export const useTerminalStore = create<TerminalState & TerminalActions>((set) => ({
  terminalId: null,
  isConnected: false,
  shell: null,

  setTerminal: (terminalId, shell) => set({ terminalId, isConnected: true, shell }),
  setDisconnected: () => set({ isConnected: false }),
  reset: () => set({ terminalId: null, isConnected: false, shell: null })
}))

// Selector hooks
export const useTerminalId = (): string | null => useTerminalStore((s) => s.terminalId)
export const useIsTerminalConnected = (): boolean => useTerminalStore((s) => s.isConnected)
