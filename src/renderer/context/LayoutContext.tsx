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

export type PanelSide = 'left' | 'right'

/** Side panel width rules in px. Dragging below `collapseBelow` collapses the panel. */
export const PANEL_WIDTH_RULES: Record<PanelSide, { defaultWidth: number; collapseBelow: number }> =
  {
    left: { defaultWidth: 300, collapseBelow: 150 },
    right: { defaultWidth: 360, collapseBelow: 200 }
  }

/** The document area never shrinks below this width because of a side panel. */
export const MIN_MAIN_WIDTH = 400

const MAX_PANEL_VIEWPORT_RATIO = 0.7

interface PanelLayout {
  isLeftCollapsed: boolean
  isRightCollapsed: boolean
  /** Saved widths. The rendered width may be smaller in a narrow window. */
  leftWidth: number
  rightWidth: number
}

const DEFAULT_LAYOUT: PanelLayout = {
  isLeftCollapsed: false,
  isRightCollapsed: false,
  leftWidth: PANEL_WIDTH_RULES.left.defaultWidth,
  rightWidth: PANEL_WIDTH_RULES.right.defaultWidth
}

interface LayoutContextValue {
  // Collapse states
  isLeftCollapsed: boolean
  isRightCollapsed: boolean
  /** Rendered panel widths, clamped to the current window. */
  leftWidth: number
  rightWidth: number
  // Toggle actions
  toggleLeft: () => void
  toggleRight: () => void
  // Open actions (idempotent)
  openRight: () => void
  /** Largest width the panel can take while keeping the document area usable. */
  getMaxPanelWidth: (side: PanelSide) => number
  /** Updates a width in memory. Call `saveLayout` when the change is done. */
  setPanelWidth: (side: PanelSide, width: number) => void
  collapsePanel: (side: PanelSide) => void
  saveLayout: () => void
}

const LayoutContext = createContext<LayoutContextValue | null>(null)

function readWidth(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : fallback
}

function maxPanelWidth(windowWidth: number, otherWidth: number): number {
  return Math.min(windowWidth * MAX_PANEL_VIEWPORT_RATIO, windowWidth - otherWidth - MIN_MAIN_WIDTH)
}

function clampWidth(width: number, min: number, max: number): number {
  return Math.round(Math.max(min, Math.min(width, max)))
}

interface LayoutProviderProps {
  children: ReactNode
}

export function LayoutProvider({ children }: LayoutProviderProps) {
  const [layout, setLayout] = useState<PanelLayout>(DEFAULT_LAYOUT)
  const layoutRef = useRef(layout)
  const [windowWidth, setWindowWidth] = useState(() => window.innerWidth)

  // Every write sends all four fields: settings:set merges top-level keys only.
  const updateLayout = useCallback((patch: Partial<PanelLayout>, persist: boolean) => {
    const next = { ...layoutRef.current, ...patch }
    layoutRef.current = next
    setLayout(next)
    if (persist) void window.api.setAppSettings({ layout: next })
  }, [])

  // Restore saved layout state on mount. Older settings files have no widths.
  useEffect(() => {
    window.api.getAppSettings().then((result) => {
      if (!result.success || !result.settings.layout) return
      const saved = result.settings.layout
      updateLayout(
        {
          isLeftCollapsed: Boolean(saved.isLeftCollapsed),
          isRightCollapsed: Boolean(saved.isRightCollapsed),
          leftWidth: readWidth(saved.leftWidth, DEFAULT_LAYOUT.leftWidth),
          rightWidth: readWidth(saved.rightWidth, DEFAULT_LAYOUT.rightWidth)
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

  // Saved widths stay as the user left them; the rendered widths fit the window.
  const { leftWidth, rightWidth } = useMemo(() => {
    const leftMin = PANEL_WIDTH_RULES.left.collapseBelow
    const rightMin = PANEL_WIDTH_RULES.right.collapseBelow
    const rightReserve = layout.isRightCollapsed ? 0 : rightMin
    const left = layout.isLeftCollapsed
      ? 0
      : clampWidth(layout.leftWidth, leftMin, maxPanelWidth(windowWidth, rightReserve))
    const right = layout.isRightCollapsed
      ? 0
      : clampWidth(layout.rightWidth, rightMin, maxPanelWidth(windowWidth, left))
    return { leftWidth: left, rightWidth: right }
  }, [layout, windowWidth])

  const getMaxPanelWidth = useCallback(
    (side: PanelSide) => maxPanelWidth(window.innerWidth, side === 'left' ? rightWidth : leftWidth),
    [leftWidth, rightWidth]
  )

  const setPanelWidth = useCallback(
    (side: PanelSide, width: number) => {
      updateLayout(
        side === 'left' ? { leftWidth: Math.round(width) } : { rightWidth: Math.round(width) },
        false
      )
    },
    [updateLayout]
  )

  const collapsePanel = useCallback(
    (side: PanelSide) => {
      updateLayout(side === 'left' ? { isLeftCollapsed: true } : { isRightCollapsed: true }, true)
    },
    [updateLayout]
  )

  const saveLayout = useCallback(() => {
    void window.api.setAppSettings({ layout: layoutRef.current })
  }, [])

  const toggleLeft = useCallback(() => {
    updateLayout({ isLeftCollapsed: !layoutRef.current.isLeftCollapsed }, true)
  }, [updateLayout])

  const toggleRight = useCallback(() => {
    updateLayout({ isRightCollapsed: !layoutRef.current.isRightCollapsed }, true)
  }, [updateLayout])

  const openRight = useCallback(() => {
    if (!layoutRef.current.isRightCollapsed) return
    updateLayout({ isRightCollapsed: false }, true)
  }, [updateLayout])

  return (
    <LayoutContext.Provider
      value={{
        isLeftCollapsed: layout.isLeftCollapsed,
        isRightCollapsed: layout.isRightCollapsed,
        leftWidth,
        rightWidth,
        toggleLeft,
        toggleRight,
        openRight,
        getMaxPanelWidth,
        setPanelWidth,
        collapsePanel,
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
