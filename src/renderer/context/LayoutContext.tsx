import {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useMemo,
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

/** Collapse state and toggle. Does not change while the sidebar is resized. */
interface LayoutContextValue {
  isLeftCollapsed: boolean
  toggleLeft: () => void
}

/** Width state for the shell and the resizer only. Changes on every resize step. */
interface SidebarWidthContextValue {
  /** Rendered sidebar width, clamped to the current window. 0 while collapsed. */
  leftWidth: number
  /** Largest width the sidebar can take while keeping the document area usable. */
  getMaxSidebarWidth: () => number
  /** Updates the width in memory. Call `saveLayout` when the change is done. */
  setSidebarWidth: (width: number) => void
  collapseLeft: () => void
  saveLayout: () => void
}

const LayoutContext = createContext<LayoutContextValue | null>(null)
const SidebarWidthContext = createContext<SidebarWidthContextValue | null>(null)

function readWidth(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : fallback
}

function maxSidebarWidth(windowWidth: number): number {
  return Math.min(windowWidth * MAX_SIDEBAR_VIEWPORT_RATIO, windowWidth - MIN_MAIN_WIDTH)
}

// The saved width stays as the user left it; the rendered width fits the window.
function renderedSidebarWidth(layout: SidebarLayout, windowWidth: number): number {
  if (layout.isLeftCollapsed) return 0
  return Math.round(
    Math.max(
      SIDEBAR_WIDTH_RULES.collapseBelow,
      Math.min(layout.leftWidth, maxSidebarWidth(windowWidth))
    )
  )
}

interface LayoutProviderProps {
  children: ReactNode
}

export function LayoutProvider({ children }: LayoutProviderProps) {
  const [layout, setLayout] = useState<SidebarLayout>(DEFAULT_LAYOUT)
  const layoutRef = useRef(layout)
  // Latest window width. State only changes when the rendered width would.
  const windowWidthRef = useRef(window.innerWidth)
  const [, setWindowWidth] = useState(() => window.innerWidth)

  // settings:set merges top-level keys only, so `layout` is always sent whole.
  const updateLayout = useCallback((patch: Partial<SidebarLayout>, persist: boolean) => {
    const next = { ...layoutRef.current, ...patch }
    const changed =
      next.isLeftCollapsed !== layoutRef.current.isLeftCollapsed ||
      next.leftWidth !== layoutRef.current.leftWidth
    if (changed) {
      layoutRef.current = next
      setLayout(next)
    }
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

  // Coalesce window resize events to one check per frame, and re-render only
  // when the clamped sidebar width actually changes.
  useEffect(() => {
    let frame: number | null = null
    const apply = (): void => {
      frame = null
      const next = window.innerWidth
      const previous = windowWidthRef.current
      if (next === previous) return
      windowWidthRef.current = next
      if (
        renderedSidebarWidth(layoutRef.current, next) !==
        renderedSidebarWidth(layoutRef.current, previous)
      ) {
        setWindowWidth(next)
      }
    }
    const handleResize = (): void => {
      if (frame === null) frame = requestAnimationFrame(apply)
    }
    window.addEventListener('resize', handleResize)
    return () => {
      window.removeEventListener('resize', handleResize)
      if (frame !== null) cancelAnimationFrame(frame)
    }
  }, [])

  const leftWidth = renderedSidebarWidth(layout, windowWidthRef.current)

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

  const layoutValue = useMemo(
    () => ({ isLeftCollapsed: layout.isLeftCollapsed, toggleLeft }),
    [layout.isLeftCollapsed, toggleLeft]
  )

  const widthValue = useMemo(
    () => ({ leftWidth, getMaxSidebarWidth, setSidebarWidth, collapseLeft, saveLayout }),
    [leftWidth, getMaxSidebarWidth, setSidebarWidth, collapseLeft, saveLayout]
  )

  return (
    <LayoutContext.Provider value={layoutValue}>
      <SidebarWidthContext.Provider value={widthValue}>{children}</SidebarWidthContext.Provider>
    </LayoutContext.Provider>
  )
}

/** Collapse state and toggle. Safe for any component; unaffected by resizing. */
export function useLayout(): LayoutContextValue {
  const context = useContext(LayoutContext)
  if (!context) {
    throw new Error('useLayout must be used within a LayoutProvider')
  }
  return context
}

/** Sidebar width and resize actions. Only the shell and its resizer should use this. */
export function useSidebarWidth(): SidebarWidthContextValue {
  const context = useContext(SidebarWidthContext)
  if (!context) {
    throw new Error('useSidebarWidth must be used within a LayoutProvider')
  }
  return context
}
