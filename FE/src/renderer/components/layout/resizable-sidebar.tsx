import { forwardRef, type ReactNode } from 'react'
import type { PanelImperativeHandle } from 'react-resizable-panels'
import * as ResizablePrimitive from 'react-resizable-panels'
import { ResizableHandle } from '../ui/resizable'
import { cn } from '@renderer/lib/utils'

interface ResizableSidebarProps {
  defaultSize: number
  minSize: number
  maxSize: number
  collapsedSize?: number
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
        maxSize={maxSize}
        collapsible={true}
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
