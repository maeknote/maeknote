import { ChevronLast } from 'lucide-react'
import { useLayout } from '@renderer/context'

export function ChatPanel() {
  const { toggleRight } = useLayout()

  return (
    <div className="h-full flex flex-col">
      {/* Header with title and toggle */}
      <div className="px-5 pt-5 pb-4 flex items-center justify-between">
        <h2 className="text-xs font-bold uppercase tracking-wider text-muted-text">
          ChatPanel
        </h2>
        <button
          onClick={toggleRight}
          className="text-muted-text hover:text-text-main transition-colors p-1 rounded hover:bg-black/5"
          aria-label="Close sidebar"
        >
          <ChevronLast className="w-5 h-5" />
        </button>
      </div>

      {/* Chat content placeholder */}
      <div className="flex-1 overflow-y-auto p-4">
        <p className="text-sm text-muted-text">AI chat will go here</p>
      </div>
    </div>
  )
}
