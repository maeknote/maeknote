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
  ...props
}: React.ComponentProps<typeof ResizablePrimitive.Separator> & {
  withHandle?: boolean
}) => (
  <ResizablePrimitive.Separator
    className={cn(
      // 드래그 가능한 실질 hit-area: 약간 넓은 스트립
      'relative flex h-full w-3 items-center justify-center cursor-col-resize transition-colors outline-none focus:outline-none active:outline-none ' +
        // 시각적으로 보이는 기본 디바이더: 1px, 중간 정렬
        'after:absolute after:inset-y-0 after:left-1/2 after:w-px after:-translate-x-1/2 after:bg-slate-200 ' +
        // 세로 그룹일 때는 가로 디바이더로 동작
        'data-[panel-group-direction=vertical]:h-px data-[panel-group-direction=vertical]:w-full ' +
        'data-[panel-group-direction=vertical]:after:left-0 data-[panel-group-direction=vertical]:after:h-px data-[panel-group-direction=vertical]:after:w-full data-[panel-group-direction=vertical]:after:-translate-x-0 ' +
        // hover 시: 드래그 hit-area 위에 있을 때만 Point Red로, 두께 2px로
        'hover:after:bg-[#C04E3E] hover:after:w-[2px]',
      className
    )}
    {...props}
  />
)

export { ResizablePanelGroup, ResizablePanel, ResizableHandle }
