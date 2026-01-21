import * as ResizablePrimitive from 'react-resizable-panels'

import { cn } from '@renderer/lib/utils'

// react-resizable-panels v4 uses Group, Panel, and Separator
const ResizablePanelGroup = ({
  className,
  ...props
}: React.ComponentProps<typeof ResizablePrimitive.Group>) => (
  <ResizablePrimitive.Group
    className={cn('flex h-full w-full data-[panel-group-direction=vertical]:flex-col', className)}
    {...props}
  />
)

const ResizablePanel = ResizablePrimitive.Panel

const ResizableHandle = ({
  className,
  withHandle,
  ...props
}: React.ComponentProps<typeof ResizablePrimitive.Separator> & {
  withHandle?: boolean
}) => (
  <ResizablePrimitive.Separator
    className={cn(
      // Base layout & Visible Line (1px width)
      'relative flex h-full w-px items-center justify-center bg-structure-line transition-colors cursor-col-resize',
      'outline-none focus:outline-none active:outline-none',

      // Vertical overrides
      'data-[panel-group-direction=vertical]:h-px data-[panel-group-direction=vertical]:w-full',

      // Hit Area (Invisible, larger for easy grabbing)
      'after:absolute after:inset-y-0 after:left-1/2 after:w-4 after:-translate-x-1/2 after:z-10',
      'data-[panel-group-direction=vertical]:after:inset-x-0 data-[panel-group-direction=vertical]:after:top-1/2 data-[panel-group-direction=vertical]:after:h-4 data-[panel-group-direction=vertical]:after:w-full data-[panel-group-direction=vertical]:after:-translate-y-1/2',

      // Interaction (Hover/Active)
      'hover:bg-swiss-red hover:w-[2px] active:bg-swiss-red active:w-[2px]',

      className
    )}
    {...props}
  />
)

export { ResizablePanelGroup, ResizablePanel, ResizableHandle }
