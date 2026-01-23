import { forwardRef, useRef, type ReactNode } from 'react'
import type { PanelImperativeHandle, PanelSize } from 'react-resizable-panels'
import * as ResizablePrimitive from 'react-resizable-panels'
import { ResizableHandle } from '../ui/resizable'
import { cn } from '@renderer/lib/utils'

interface ResizableSidebarProps {
  /**
   * Initial size as percentage of group (0-100).
   */
  defaultSize: number
  /**
   * Minimum size of the panel. Can be percentage (number) or absolute (e.g. '260px').
   */
  minSize: number | string
  /**
   * Optional maximum size. If omitted, max size is derived from siblings.
   */
  maxSize?: number | string
  /**
   * Size when collapsed. 0 is fully hidden.
   */
  collapsedSize?: number | string
  side: 'left' | 'right'
  children: ReactNode
  className?: string
  /**
   * Called when the panel is collapsed
   */
  onCollapse?: () => void
  /**
   * Called when the panel is expanded
   */
  onExpand?: () => void
}

export const ResizableSidebar = forwardRef<PanelImperativeHandle, ResizableSidebarProps>(
  (
    {
      defaultSize,
      minSize,
      maxSize,
      collapsedSize = 0,
      side,
      children,
      className,
      onCollapse,
      onExpand,
    },
    ref
  ) => {
    const wasCollapsedRef = useRef(false)

    // Handle resize to detect collapse/expand state changes
    const handleResize = (panelSize: PanelSize) => {
      const collapsedThreshold =
        typeof collapsedSize === 'number' ? collapsedSize : parseFloat(collapsedSize) || 0
      const isNowCollapsed = panelSize.asPercentage <= collapsedThreshold

      if (isNowCollapsed && !wasCollapsedRef.current) {
        wasCollapsedRef.current = true
        onCollapse?.()
      } else if (!isNowCollapsed && wasCollapsedRef.current) {
        wasCollapsedRef.current = false
        onExpand?.()
      }
    }

    const panel = (
      <ResizablePrimitive.Panel
        panelRef={ref}
        defaultSize={defaultSize}
        minSize={minSize}
        {...(maxSize !== undefined ? { maxSize } : {})}
        collapsible={true}
        collapsedSize={collapsedSize}
        onResize={handleResize}
        className={cn('h-full transition-all duration-300', className)}
      >
        {children}
      </ResizablePrimitive.Panel>
    )

    const handle = <ResizableHandle withHandle />

    // Left sidebar: Panel -> Handle
    // Right sidebar: Handle -> Panel
    return side === 'left' ? (
      <>
        {panel}
        {handle}
      </>
    ) : (
      <>
        {handle}
        {panel}
      </>
    )
  }
)

ResizableSidebar.displayName = 'ResizableSidebar'
