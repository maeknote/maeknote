import {
  createContext,
  useContext,
  useState,
  useCallback,
  type ReactNode,
  type RefObject,
} from 'react'
import type { PanelImperativeHandle } from 'react-resizable-panels'

interface LayoutContextValue {
  // Collapse states
  isLeftCollapsed: boolean
  isRightCollapsed: boolean
  // Toggle actions
  toggleLeft: () => void
  toggleRight: () => void
  // State setters (for syncing with panel events)
  setLeftCollapsed: (collapsed: boolean) => void
  setRightCollapsed: (collapsed: boolean) => void
  // Panel refs registration
  registerLeftPanel: (ref: RefObject<PanelImperativeHandle | null>) => void
  registerRightPanel: (ref: RefObject<PanelImperativeHandle | null>) => void
}

const LayoutContext = createContext<LayoutContextValue | null>(null)

interface LayoutProviderProps {
  children: ReactNode
}

export function LayoutProvider({ children }: LayoutProviderProps) {
  const [isLeftCollapsed, setIsLeftCollapsed] = useState(false)
  const [isRightCollapsed, setIsRightCollapsed] = useState(false)

  const [leftPanelRef, setLeftPanelRef] =
    useState<RefObject<PanelImperativeHandle | null> | null>(null)
  const [rightPanelRef, setRightPanelRef] =
    useState<RefObject<PanelImperativeHandle | null> | null>(null)

  const registerLeftPanel = useCallback(
    (ref: RefObject<PanelImperativeHandle | null>) => {
      setLeftPanelRef(ref)
    },
    []
  )

  const registerRightPanel = useCallback(
    (ref: RefObject<PanelImperativeHandle | null>) => {
      setRightPanelRef(ref)
    },
    []
  )

  const setLeftCollapsed = useCallback((collapsed: boolean) => {
    setIsLeftCollapsed(collapsed)
  }, [])

  const setRightCollapsed = useCallback((collapsed: boolean) => {
    setIsRightCollapsed(collapsed)
  }, [])

  const toggleLeft = useCallback(() => {
    if (!leftPanelRef?.current) return

    if (isLeftCollapsed) {
      leftPanelRef.current.expand()
    } else {
      leftPanelRef.current.collapse()
    }
    // State will be updated by onCollapse/onExpand callbacks
  }, [isLeftCollapsed, leftPanelRef])

  const toggleRight = useCallback(() => {
    if (!rightPanelRef?.current) return

    if (isRightCollapsed) {
      rightPanelRef.current.expand()
    } else {
      rightPanelRef.current.collapse()
    }
    // State will be updated by onCollapse/onExpand callbacks
  }, [isRightCollapsed, rightPanelRef])

  return (
    <LayoutContext.Provider
      value={{
        isLeftCollapsed,
        isRightCollapsed,
        toggleLeft,
        toggleRight,
        setLeftCollapsed,
        setRightCollapsed,
        registerLeftPanel,
        registerRightPanel,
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
