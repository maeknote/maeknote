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
    <div className="w-screen h-screen overflow-hidden bg-[#F8F7F2]">
      <ResizablePanelGroup orientation="horizontal" className="h-full w-full">
        {/* Left: Explorer */}
        <ResizableSidebar
          ref={leftPanelRef}
          side="left"
          defaultSize={20}
          minSize="150px"
          collapsedSize={0}
          className="bg-[#F8F7F2] flex flex-col h-full"
        >
          <div className="flex items-center justify-between p-2 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-[var(--color-text)]">Explorer</h2>
          </div>
          <div className="flex-1 overflow-y-auto">{explorer}</div>
        </ResizableSidebar>

        {/* Center: Editor */}
        <ResizablePanel defaultSize={60} minSize="150px" className="bg-[#F8F7F2] h-full">
          <main className="h-full w-full bg-[#F8F7F2] overflow-y-auto">
            <div className="max-w-[70ch] mx-auto p-8">{editor}</div>
          </main>
        </ResizablePanel>

        {/* Right: ChatPanel */}
        <ResizableSidebar
          ref={rightPanelRef}
          side="right"
          defaultSize={20}
          minSize="150px"
          collapsedSize={0}
          className="bg-[#F8F7F2] flex flex-col h-full"
        >
          <div className="flex items-center justify-between p-2 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-[var(--color-text)]">ChatPanel</h2>
          </div>
          <div className="flex-1 overflow-y-auto">{chatPanel}</div>
        </ResizableSidebar>
      </ResizablePanelGroup>
    </div>
  )
}
