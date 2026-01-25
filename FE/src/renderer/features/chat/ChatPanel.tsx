import { ChevronLast } from 'lucide-react'
import { useLayout } from '@renderer/context'

export function ChatPanel() {
  const { toggleRight } = useLayout()

  return (
    <div className="h-full flex flex-col">
      {/* Header - aligned with Mac traffic lights */}
      <div
        className="h-[38px] pl-5 pr-4 flex items-center justify-between shrink-0"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        <h2 className="text-[10px] font-bold uppercase tracking-wider text-muted-text">
          ChatPanel
        </h2>
        <button
          onClick={toggleRight}
          className="flex items-center justify-center w-8 h-8 rounded-full text-muted-text hover:text-text-main hover:bg-black/5 transition-colors"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          aria-label="Close sidebar"
        >
          <ChevronLast className="w-4 h-4" />
        </button>
      </div>

      {/* Chat content placeholder */}
      <div className="flex-1 overflow-y-auto p-4">
        <p className="text-sm text-muted-text">AI chat will go here</p>
      </div>
    </div>
  )
}
