import { ChevronFirst } from 'lucide-react'
import { useLayout } from '@renderer/context'

/** Mac-style traffic light buttons */
function TrafficLights() {
  return (
    <div className="flex gap-2 group">
      <div className="w-3 h-3 rounded-full bg-[#FF5F57] border border-[#E0443E]" />
      <div className="w-3 h-3 rounded-full bg-[#FEBC2E] border border-[#D89E24]" />
      <div className="w-3 h-3 rounded-full bg-[#28C840] border border-[#1AAB29]" />
    </div>
  )
}

export function Explorer() {
  const { toggleLeft } = useLayout()

  return (
    <div className="h-full flex flex-col">
      {/* Header with traffic lights and toggle */}
      <div className="px-5 pt-5 pb-2 flex items-center justify-between">
        <TrafficLights />
        <button
          onClick={toggleLeft}
          className="text-muted-text hover:text-text-main transition-colors p-1 rounded hover:bg-black/5"
          aria-label="Close sidebar"
        >
          <ChevronFirst className="w-5 h-5" />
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
