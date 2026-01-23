import {
  createContext,
  useContext,
  useState,
  useCallback,
  type ReactNode,
} from 'react'

interface LayoutContextValue {
  // Collapse states
  isLeftCollapsed: boolean
  isRightCollapsed: boolean
  // Toggle actions
  toggleLeft: () => void
  toggleRight: () => void
}

const LayoutContext = createContext<LayoutContextValue | null>(null)

interface LayoutProviderProps {
  children: ReactNode
}

export function LayoutProvider({ children }: LayoutProviderProps) {
  const [isLeftCollapsed, setIsLeftCollapsed] = useState(false)
  const [isRightCollapsed, setIsRightCollapsed] = useState(false)

  const toggleLeft = useCallback(() => {
    setIsLeftCollapsed((prev) => !prev)
  }, [])

  const toggleRight = useCallback(() => {
    setIsRightCollapsed((prev) => !prev)
  }, [])

  return (
    <LayoutContext.Provider
      value={{
        isLeftCollapsed,
        isRightCollapsed,
        toggleLeft,
        toggleRight,
      }}
    >
      {children}
    </LayoutContext.Provider>
  )
}

export function useLayout() {
  const context = useContext(LayoutContext)
  if (!context) {
    throw new Error('useLayout must be used within a LayoutProvider')
  }
  return context
}
