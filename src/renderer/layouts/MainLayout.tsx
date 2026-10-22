import { type ReactNode } from 'react'
import { SidePanelResizer } from '../shared/components'
import { LayoutProvider, SIDEBAR_WIDTH_RULES, useLayout } from '../context'
import { useAutoUpdate } from '../features/updater'

interface MainLayoutProps {
  explorer: ReactNode
  editor: ReactNode
}

function MainLayoutContent({ explorer, editor }: MainLayoutProps) {
  const {
    isLeftCollapsed,
    leftWidth,
    getMaxSidebarWidth,
    setSidebarWidth,
    collapseLeft,
    saveLayout
  } = useLayout()
  useAutoUpdate()

  // Flat two-column shell: the sidebar sits on the warm chrome surface and
  // meets the document area without a border.
  return (
    <div className="w-screen h-screen overflow-hidden flex bg-surface">
      {!isLeftCollapsed && (
        <div className="relative h-full shrink-0" style={{ width: leftWidth }}>
          <aside className="h-full w-full overflow-hidden bg-warm-vellum">{explorer}</aside>
          <SidePanelResizer
            width={leftWidth}
            minWidth={SIDEBAR_WIDTH_RULES.collapseBelow}
            getMaxWidth={getMaxSidebarWidth}
            onResize={setSidebarWidth}
            onCollapse={collapseLeft}
            onResizeEnd={saveLayout}
          />
        </div>
      )}

      <main className="flex-1 min-w-0 h-full overflow-hidden bg-surface text-neutral-ink">
        {editor}
      </main>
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
