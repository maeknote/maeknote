import { forwardRef, type ReactNode } from 'react'
import type { PanelImperativeHandle } from 'react-resizable-panels'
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
  side: 'left' | 'right'
  children: ReactNode
  className?: string
}

export const ResizableSidebar = forwardRef<PanelImperativeHandle, ResizableSidebarProps>(
  (
    {
      defaultSize,
      minSize,
      maxSize,
      side,
      children,
      className,
    },
    ref
  ) => {
    const panel = (
      <ResizablePrimitive.Panel
        panelRef={ref}
        defaultSize={defaultSize}
        minSize={minSize}
        {...(maxSize !== undefined ? { maxSize } : {})}
        // collapsible=false prevents drag from collapsing below minSize
        collapsible={false}
        className={cn('h-full', className)}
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
