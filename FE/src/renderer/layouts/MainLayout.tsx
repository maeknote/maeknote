import { type ReactNode, useRef } from 'react'
import type { PanelImperativeHandle } from 'react-resizable-panels'
import { ResizablePanelGroup, ResizablePanel } from '../components/ui/resizable'
import { ResizableSidebar } from '../components/layout/resizable-sidebar'

interface MainLayoutProps {
  explorer: ReactNode
  editor: ReactNode
  chatPanel: ReactNode
}

export function MainLayout({ explorer, editor, chatPanel }: MainLayoutProps) {
  const leftPanelRef = useRef<PanelImperativeHandle>(null)
  const rightPanelRef = useRef<PanelImperativeHandle>(null)

  return (
    <div className="w-screen h-screen overflow-hidden bg-paper-white">
      <ResizablePanelGroup orientation="horizontal" className="h-full w-full">
        {/* Left: Explorer */}
        <ResizableSidebar
          ref={leftPanelRef}
          side="left"
          defaultSize={20}
          minSize="150px"
          collapsedSize={0}
          className="bg-fog-grey h-full"
        >
          <div className="h-full overflow-hidden">{explorer}</div>
        </ResizableSidebar>

        {/* Center: Editor */}
        <ResizablePanel defaultSize={60} minSize="150px" className="bg-paper-white h-full">
          <main className="h-full w-full bg-paper-white overflow-hidden text-neutral-ink">
            {editor}
          </main>
        </ResizablePanel>

        {/* Right: ChatPanel */}
        <ResizableSidebar
          ref={rightPanelRef}
          side="right"
          defaultSize={20}
          minSize="150px"
          collapsedSize={0}
          className="bg-warm-concrete h-full"
        >
          <div className="h-full overflow-hidden">{chatPanel}</div>
        </ResizableSidebar>
      </ResizablePanelGroup>
    </div>
  )
}
