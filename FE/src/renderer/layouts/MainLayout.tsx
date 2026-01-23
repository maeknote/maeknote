import { type ReactNode, useRef, useEffect } from 'react'
import type { PanelImperativeHandle } from 'react-resizable-panels'
import { ResizablePanelGroup, ResizablePanel } from '../components/ui/resizable'
import { ResizableSidebar } from '../components/layout/resizable-sidebar'
import { LayoutProvider, useLayout } from '../context'

interface MainLayoutProps {
  explorer: ReactNode
  editor: ReactNode
  chatPanel: ReactNode
}

function MainLayoutContent({ explorer, editor, chatPanel }: MainLayoutProps) {
  const leftPanelRef = useRef<PanelImperativeHandle>(null)
  const rightPanelRef = useRef<PanelImperativeHandle>(null)

  const { registerLeftPanel, registerRightPanel, setLeftCollapsed, setRightCollapsed } = useLayout()

  useEffect(() => {
    registerLeftPanel(leftPanelRef)
    registerRightPanel(rightPanelRef)
  }, [registerLeftPanel, registerRightPanel])

  return (
    <div className="w-screen h-screen overflow-hidden bg-white p-4">
      <ResizablePanelGroup orientation="horizontal" className="h-full w-full gap-4">
        {/* Left: Explorer */}
        <ResizableSidebar
          ref={leftPanelRef}
          side="left"
          defaultSize={20}
          minSize={15}
          collapsedSize={0}
          onCollapse={() => setLeftCollapsed(true)}
          onExpand={() => setLeftCollapsed(false)}
        >
          <div className="h-full overflow-hidden bg-warm-vellum rounded-2xl shadow-floating">
            {explorer}
          </div>
        </ResizableSidebar>

        {/* Center: Editor */}
        <ResizablePanel defaultSize={60} minSize={20} className="h-full">
          <main className="h-full w-full bg-white overflow-hidden text-neutral-ink">
            {editor}
          </main>
        </ResizablePanel>

        {/* Right: ChatPanel */}
        <ResizableSidebar
          ref={rightPanelRef}
          side="right"
          defaultSize={20}
          minSize={15}
          collapsedSize={0}
          onCollapse={() => setRightCollapsed(true)}
          onExpand={() => setRightCollapsed(false)}
        >
          <div className="h-full overflow-hidden bg-warm-stone rounded-2xl shadow-floating">
            {chatPanel}
          </div>
        </ResizableSidebar>
      </ResizablePanelGroup>
    </div>
  )
}

export function MainLayout(props: MainLayoutProps) {
  return (
    <LayoutProvider>
      <MainLayoutContent {...props} />
    </LayoutProvider>
  )
}
