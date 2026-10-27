import { type ReactNode } from 'react'
import { SidePanelResizer } from '../shared/components'
import { LayoutProvider, SIDEBAR_WIDTH_RULES, useLayout, useSidebarWidth } from '../context'
import { useAutoUpdate } from '../features/updater'

interface MainLayoutProps {
  explorer: ReactNode
  editor: ReactNode
}

// `explorer` and `editor` are elements created by the parent, so re-rendering
// this shell for a width change does not re-render either of them.
function MainLayoutContent({ explorer, editor }: MainLayoutProps) {
  const { isLeftCollapsed } = useLayout()
  const { leftWidth, getMaxSidebarWidth, setSidebarWidth, collapseLeft, saveLayout } =
    useSidebarWidth()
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
