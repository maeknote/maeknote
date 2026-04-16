import { type ReactNode } from 'react'
import { ResizablePanelGroup, ResizablePanel, ResizableSidebar } from '../shared/components'
import { LayoutProvider, useLayout } from '../context'
import { useAutoUpdate } from '../features/updater'
import { PersistentTerminalHost } from '../features/terminal'

interface MainLayoutProps {
  explorer: ReactNode
  editor: ReactNode
  chatPanel: ReactNode
}

function MainLayoutContent({ explorer, editor, chatPanel }: MainLayoutProps) {
  const { isLeftCollapsed, isRightCollapsed } = useLayout()
  useAutoUpdate()

  return (
    <div className={`w-screen h-screen overflow-hidden bg-surface pt-[6px] pb-2 ${isLeftCollapsed ? 'pl-0' : 'pl-2'} ${isRightCollapsed ? 'pr-0' : 'pr-2'}`}>
      <ResizablePanelGroup orientation="horizontal" className="h-full w-full">
        {/* Left: Explorer - conditionally rendered */}
        {!isLeftCollapsed && (
          <ResizableSidebar
            side="left"
            defaultSize={20}
            minSize="200px"
          >
            <div className="glass-panel glass-panel-inner h-full overflow-hidden bg-warm-vellum rounded-2xl border border-default">
              {explorer}
            </div>
          </ResizableSidebar>
        )}

        {/* Center: Editor */}
        <ResizablePanel defaultSize={isLeftCollapsed && isRightCollapsed ? 100 : 52} minSize="400px" className="h-full">
          <main className="h-full w-full bg-surface overflow-hidden text-neutral-ink">
            {editor}
          </main>
        </ResizablePanel>

        {/* Right: ChatPanel - conditionally rendered */}
        {!isRightCollapsed && (
          <ResizableSidebar
            side="right"
            defaultSize={28}
            minSize="200px"
          >
            <div className="glass-panel glass-panel-inner h-full overflow-hidden bg-warm-stone rounded-2xl border border-default">
              {chatPanel}
            </div>
          </ResizableSidebar>
        )}
      </ResizablePanelGroup>
      <PersistentTerminalHost />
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
