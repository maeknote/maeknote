import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  type ReactNode,
} from 'react'

interface LayoutContextValue {
  // Collapse states
  isLeftCollapsed: boolean
  isRightCollapsed: boolean
  // Toggle actions
  toggleLeft: () => void
  toggleRight: () => void
  // Open actions (idempotent)
  openRight: () => void
}

const LayoutContext = createContext<LayoutContextValue | null>(null)

interface LayoutProviderProps {
  children: ReactNode
}

export function LayoutProvider({ children }: LayoutProviderProps) {
  const [isLeftCollapsed, setIsLeftCollapsed] = useState(false)
  const [isRightCollapsed, setIsRightCollapsed] = useState(false)

  // Restore saved layout state on mount
  useEffect(() => {
    window.api.getAppSettings().then((result) => {
      if (result.success && result.settings.layout) {
        setIsLeftCollapsed(result.settings.layout.isLeftCollapsed)
        setIsRightCollapsed(result.settings.layout.isRightCollapsed)
      }
    })
  }, [])

  const toggleLeft = useCallback(() => {
    setIsLeftCollapsed((prev) => {
      const next = !prev
      window.api.setAppSettings({
        layout: { isLeftCollapsed: next, isRightCollapsed },
      })
      return next
    })
  }, [isRightCollapsed])

  const toggleRight = useCallback(() => {
    setIsRightCollapsed((prev) => {
      const next = !prev
      window.api.setAppSettings({
        layout: { isLeftCollapsed, isRightCollapsed: next },
      })
      return next
    })
  }, [isLeftCollapsed])

  const openRight = useCallback(() => {
    setIsRightCollapsed((prev) => {
      if (!prev) return prev
      window.api.setAppSettings({
        layout: { isLeftCollapsed, isRightCollapsed: false },
      })
      return false
    })
  }, [isLeftCollapsed])

  return (
    <LayoutContext.Provider
      value={{
        isLeftCollapsed,
        isRightCollapsed,
        toggleLeft,
        toggleRight,
        openRight,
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
