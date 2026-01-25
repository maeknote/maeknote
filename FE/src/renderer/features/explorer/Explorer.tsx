import { ChevronFirst } from 'lucide-react'
import { useLayout } from '@renderer/context'

export function Explorer() {
  const { toggleLeft } = useLayout()

  return (
    <div className="h-full flex flex-col text-gray-300">
      {/* Header - aligned with Mac traffic lights */}
      <div
        className="h-[38px] pl-[78px] pr-4 flex items-center justify-end shrink-0"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        <button
          onClick={toggleLeft}
          className="flex items-center justify-center w-8 h-8 rounded-full text-gray-500 hover:text-white hover:bg-white/10 transition-colors"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          aria-label="Close sidebar"
        >
          <ChevronFirst className="w-4 h-4" />
        </button>
      </div>

      {/* Section title */}
      <div className="px-5 py-4">
        <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-4">
          Explore
        </h2>

        {/* File tree placeholder */}
        <div className="flex-1 overflow-y-auto">
          <p className="text-sm text-gray-500">File tree will go here</p>
        </div>
      </div>
    </div>
  )
}
