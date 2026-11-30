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
  withHandle: _withHandle,
  ...props
}: React.ComponentProps<typeof ResizablePrimitive.Separator> & {
  withHandle?: boolean
}) => (
  <ResizablePrimitive.Separator
    className={cn(
      // Base layout - Invisible but wide enough for easy grabbing
      'relative flex h-full w-4 -mx-2 items-center justify-center bg-transparent transition-colors cursor-col-resize z-10',
      'outline-none focus:outline-none active:outline-none',

      // A vertical group's separator is a horizontal bar. v4 marks it only with
      // aria-orientation; without this it keeps h-full and takes the group's height.
      'aria-[orientation=horizontal]:h-4 aria-[orientation=horizontal]:-my-2 aria-[orientation=horizontal]:mx-0 aria-[orientation=horizontal]:w-full aria-[orientation=horizontal]:cursor-row-resize',

      className
    )}
    {...props}
  />
)

export { ResizablePanelGroup, ResizablePanel, ResizableHandle }
