import { type ReactNode } from 'react'

interface MainLayoutProps {
  sidebar: ReactNode
  editor: ReactNode
  gutter: ReactNode
}

export function MainLayout({ sidebar, editor, gutter }: MainLayoutProps) {
  return (
    <div className="w-screen h-screen overflow-hidden flex flex-row">
      {/* Zone 1: Sidebar */}
      <aside className="w-[260px] bg-[#F9F9F8] border-r border-slate-200 h-full overflow-y-auto">
        {sidebar}
      </aside>

      {/* Zone 2: Editor */}
      <main className="flex-1 bg-white min-w-0 overflow-y-auto">
        <div className="max-w-[70ch] mx-auto p-8">
          {editor}
        </div>
      </main>

      {/* Zone 3: Gutter */}
      <aside className="w-[320px] bg-white border-l border-slate-100 h-full">
        {gutter}
      </aside>
    </div>
  )
}
