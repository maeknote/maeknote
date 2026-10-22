import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
  type ReactNode
} from 'react'

/** Sidebar width rules in px. Dragging below `collapseBelow` collapses the sidebar. */
export const SIDEBAR_WIDTH_RULES = { defaultWidth: 300, collapseBelow: 150 }

/** The document area never shrinks below this width because of the sidebar. */
export const MIN_MAIN_WIDTH = 400

const MAX_SIDEBAR_VIEWPORT_RATIO = 0.7

interface SidebarLayout {
  isLeftCollapsed: boolean
  /** Saved width. The rendered width may be smaller in a narrow window. */
  leftWidth: number
}

const DEFAULT_LAYOUT: SidebarLayout = {
  isLeftCollapsed: false,
  leftWidth: SIDEBAR_WIDTH_RULES.defaultWidth
}

interface LayoutContextValue {
  isLeftCollapsed: boolean
  /** Rendered sidebar width, clamped to the current window. */
  leftWidth: number
  toggleLeft: () => void
  /** Largest width the sidebar can take while keeping the document area usable. */
  getMaxSidebarWidth: () => number
  /** Updates the width in memory. Call `saveLayout` when the change is done. */
  setSidebarWidth: (width: number) => void
  collapseLeft: () => void
  saveLayout: () => void
}

const LayoutContext = createContext<LayoutContextValue | null>(null)

function readWidth(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : fallback
}

function maxSidebarWidth(windowWidth: number): number {
  return Math.min(windowWidth * MAX_SIDEBAR_VIEWPORT_RATIO, windowWidth - MIN_MAIN_WIDTH)
}

interface LayoutProviderProps {
  children: ReactNode
}

export function LayoutProvider({ children }: LayoutProviderProps) {
  const [layout, setLayout] = useState<SidebarLayout>(DEFAULT_LAYOUT)
  const layoutRef = useRef(layout)
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth)

  // settings:set merges top-level keys only, so `layout` is always sent whole.
  const updateLayout = useCallback((patch: Partial<SidebarLayout>, persist: boolean) => {
    const next = { ...layoutRef.current, ...patch }
    layoutRef.current = next
    setLayout(next)
    if (persist) void window.api.setAppSettings({ layout: next })
  }, [])

  // Restore saved layout state on mount. Older settings files have no width.
  useEffect(() => {
    window.api.getAppSettings().then((result) => {
      if (!result.success || !result.settings.layout) return
      const saved = result.settings.layout
      updateLayout(
        {
          isLeftCollapsed: Boolean(saved.isLeftCollapsed),
          leftWidth: readWidth(saved.leftWidth, DEFAULT_LAYOUT.leftWidth)
        },
        false
      )
    })
  }, [updateLayout])

  useEffect(() => {
    const handleResize = (): void => setWindowWidth(window.innerWidth)
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  // The saved width stays as the user left it; the rendered width fits the window.
  const leftWidth = layout.isLeftCollapsed
    ? 0
    : Math.round(
        Math.max(
          SIDEBAR_WIDTH_RULES.collapseBelow,
          Math.min(layout.leftWidth, maxSidebarWidth(windowWidth))
        )
      )

  const getMaxSidebarWidth = useCallback(() => maxSidebarWidth(window.innerWidth), [])

  const setSidebarWidth = useCallback(
    (width: number) => updateLayout({ leftWidth: Math.round(width) }, false),
    [updateLayout]
  )

  const collapseLeft = useCallback(
    () => updateLayout({ isLeftCollapsed: true }, true),
    [updateLayout]
  )

  const saveLayout = useCallback(() => {
    void window.api.setAppSettings({ layout: layoutRef.current })
  }, [])

  const toggleLeft = useCallback(() => {
    updateLayout({ isLeftCollapsed: !layoutRef.current.isLeftCollapsed }, true)
  }, [updateLayout])

  return (
    <LayoutContext.Provider
      value={{
        isLeftCollapsed: layout.isLeftCollapsed,
        leftWidth,
        toggleLeft,
        getMaxSidebarWidth,
        setSidebarWidth,
        collapseLeft,
        saveLayout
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
