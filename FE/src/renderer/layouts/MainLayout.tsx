import { type ReactNode, useState, useRef } from 'react'
import type { PanelImperativeHandle } from 'react-resizable-panels'
import { ResizablePanelGroup, ResizablePanel } from '../components/ui/resizable'
import { ResizableSidebar } from '../components/layout/resizable-sidebar'
import { SidebarToggle } from '../components/ui/sidebar-toggle'

interface MainLayoutProps {
  explorer: ReactNode
  editor: ReactNode
  chatPanel: ReactNode
}

export function MainLayout({ explorer, editor, chatPanel }: MainLayoutProps) {
  const [isLeftOpen, setIsLeftOpen] = useState(true)
  const [isRightOpen, setIsRightOpen] = useState(true)
  const leftPanelRef = useRef<PanelImperativeHandle>(null)
  const rightPanelRef = useRef<PanelImperativeHandle>(null)

  const toggleLeft = () => {
    const panel = leftPanelRef.current
    if (panel) {
      if (panel.isCollapsed()) {
        panel.expand()
        setIsLeftOpen(true)
      } else {
        panel.collapse()
        setIsLeftOpen(false)
      }
    }
  }

  const toggleRight = () => {
    const panel = rightPanelRef.current
    if (panel) {
      if (panel.isCollapsed()) {
        panel.expand()
        setIsRightOpen(true)
      } else {
        panel.collapse()
        setIsRightOpen(false)
      }
    }
  }

  return (
    <div className="w-screen h-screen overflow-hidden bg-white">
      <ResizablePanelGroup orientation="horizontal" className="h-full w-full">
        {/* Left: Explorer */}
        <ResizableSidebar
          ref={leftPanelRef}
          side="left"
          defaultSize={20}
          minSize={15}
          maxSize={30}
          collapsedSize={0}
          className="bg-white flex flex-col h-full"
        >
          <div className="flex items-center justify-between p-2 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-700">Explorer</h2>
            <SidebarToggle direction="left" isOpen={isLeftOpen} onClick={toggleLeft} />
          </div>
          <div className="flex-1 overflow-y-auto">{explorer}</div>
        </ResizableSidebar>

        {/* Center: Editor */}
        <ResizablePanel defaultSize={60} minSize={40} className="bg-white h-full">
          <main className="h-full w-full bg-white overflow-y-auto">
            <div className="max-w-[70ch] mx-auto p-8">{editor}</div>
          </main>
        </ResizablePanel>

        {/* Right: ChatPanel */}
        <ResizableSidebar
          ref={rightPanelRef}
          side="right"
          defaultSize={20}
          minSize={20}
          maxSize={40}
          collapsedSize={0}
          className="bg-white flex flex-col h-full"
        >
          <div className="flex items-center justify-between p-2 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-700">ChatPanel</h2>
            <SidebarToggle direction="right" isOpen={isRightOpen} onClick={toggleRight} />
          </div>
          <div className="flex-1 overflow-y-auto">{chatPanel}</div>
        </ResizableSidebar>
      </ResizablePanelGroup>
    </div>
  )
}
