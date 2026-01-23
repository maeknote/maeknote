import { ChevronFirst } from 'lucide-react'
import { useLayout } from '@renderer/context'

export function Explorer() {
  const { toggleLeft } = useLayout()

  return (
    <div className="h-full flex flex-col">
      {/* Header - aligned with Mac traffic lights */}
      <div
        className="h-[38px] pl-[78px] pr-3 flex items-center justify-end shrink-0"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        <button
          onClick={toggleLeft}
          className="text-muted-text hover:text-text-main transition-colors p-0.5 rounded hover:bg-black/5"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          aria-label="Close sidebar"
        >
          <ChevronFirst className="w-4 h-4" />
        </button>
      </div>

      {/* Section title */}
      <div className="px-5 py-4">
        <h2 className="text-xs font-bold uppercase tracking-wider text-muted-text mb-4">
          Explore
        </h2>

        {/* File tree placeholder */}
        <div className="flex-1 overflow-y-auto">
          <p className="text-sm text-muted-text">File tree will go here</p>
        </div>
      </div>
    </div>
  )
}
