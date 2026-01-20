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
  /**
   * Size when collapsed. 0 is fully hidden.
   */
  collapsedSize?: number | string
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
      collapsedSize = 0,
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
        // 드래그로 collapse(0px)되는 동작을 완전히 차단한다.
        // minSize는 항상 유지된다.
        collapsible={false}
        collapsedSize={collapsedSize}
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
