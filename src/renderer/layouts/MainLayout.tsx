import { type ReactNode } from 'react'
import { SidePanelResizer } from '../shared/components'
import { LayoutProvider, PANEL_WIDTH_RULES, useLayout } from '../context'
import { useAutoUpdate } from '../features/updater'
import { PersistentTerminalHost } from '../features/terminal'

interface MainLayoutProps {
  explorer: ReactNode
  editor: ReactNode
  chatPanel: ReactNode
}

function MainLayoutContent({ explorer, editor, chatPanel }: MainLayoutProps) {
  const {
    isLeftCollapsed,
    isRightCollapsed,
    leftWidth,
    rightWidth,
    getMaxPanelWidth,
    setPanelWidth,
    collapsePanel,
    saveLayout
  } = useLayout()
  useAutoUpdate()

  // Flat shell: the side panels share the warm chrome surface and meet the
  // document area without borders.
  return (
    <div className="w-screen h-screen overflow-hidden flex bg-surface">
      {!isLeftCollapsed && (
        <div className="relative h-full shrink-0" style={{ width: leftWidth }}>
          <aside className="h-full w-full overflow-hidden bg-warm-vellum">{explorer}</aside>
          <SidePanelResizer
            side="left"
            width={leftWidth}
            minWidth={PANEL_WIDTH_RULES.left.collapseBelow}
            getMaxWidth={() => getMaxPanelWidth('left')}
            onResize={(width) => setPanelWidth('left', width)}
            onCollapse={() => collapsePanel('left')}
            onResizeEnd={saveLayout}
          />
        </div>
      )}

      <main className="flex-1 min-w-0 h-full overflow-hidden bg-surface text-neutral-ink">
        {editor}
      </main>

      {!isRightCollapsed && (
        <div className="relative h-full shrink-0" style={{ width: rightWidth }}>
          <SidePanelResizer
            side="right"
            width={rightWidth}
            minWidth={PANEL_WIDTH_RULES.right.collapseBelow}
            getMaxWidth={() => getMaxPanelWidth('right')}
            onResize={(width) => setPanelWidth('right', width)}
            onCollapse={() => collapsePanel('right')}
            onResizeEnd={saveLayout}
          />
          <aside className="h-full w-full overflow-hidden bg-warm-vellum">{chatPanel}</aside>
        </div>
      )}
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
