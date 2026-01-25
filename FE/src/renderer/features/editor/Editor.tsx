import { ChevronLast, ChevronFirst, FileText, X, Plus } from 'lucide-react'
import { useLayout } from '@renderer/context'

interface TabProps {
  name: string
  isActive?: boolean
  onClose?: () => void
}

function Tab({ name, isActive = false, onClose }: TabProps) {
  const noDragStyle = { WebkitAppRegion: 'no-drag' } as React.CSSProperties

  if (isActive) {
    return (
      <div
        className="relative flex items-center gap-1.5 px-3 py-1 bg-white rounded-t-md border-t border-x border-border-gray text-text-main cursor-default min-w-[100px] justify-center shadow-sm"
        style={noDragStyle}
      >
        <FileText className="w-3.5 h-3.5 text-swiss-red" />
        <span className="text-xs font-medium">{name}</span>
        <button
          onClick={onClose}
          className="text-gray-400 hover:text-swiss-red cursor-pointer ml-0.5"
          aria-label="Close tab"
        >
          <X className="w-3 h-3" />
        </button>
        {/* Active tab bottom line cover */}
        <div className="absolute bottom-[-1px] left-0 right-0 h-[2px] bg-white z-10" />
      </div>
    )
  }

  return (
    <div
      className="flex items-center gap-1.5 px-3 py-1 text-muted-text hover:text-text-main cursor-pointer hover:bg-gray-50 rounded-t-md transition-colors"
      style={noDragStyle}
    >
      <FileText className="w-3.5 h-3.5" />
      <span className="text-xs font-normal">{name}</span>
    </div>
  )
}

export function Editor() {
  const { isLeftCollapsed, isRightCollapsed, toggleLeft, toggleRight } = useLayout()

  // Placeholder content for testing
  const longText = Array(50)
    .fill(0)
    .map(
      (_, i) =>
        `This is paragraph ${i + 1}. Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.`
    )
    .join('\n\n')

  const noDragStyle = { WebkitAppRegion: 'no-drag' } as React.CSSProperties

  return (
    <div className="h-full flex flex-col bg-white">
      {/* Tab Bar - aligned with Mac traffic lights */}
      <div
        className={`h-[44px] flex items-center px-4 gap-2 border-b border-border-gray shrink-0 ${isLeftCollapsed ? 'ml-0' : 'ml-3'} ${isRightCollapsed ? 'mr-0' : 'mr-3'}`}
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        {/* Left collapsed area: space for Mac traffic lights + open toggle */}
        {isLeftCollapsed && (
          <div className="flex items-center pl-[70px] pr-3 border-r border-border-gray mr-2">
            <button
              onClick={toggleLeft}
              className="group relative flex items-center justify-center w-8 h-8 rounded-full bg-white/50 hover:bg-white/80 backdrop-blur-sm border border-black/5 shadow-[0_2px_5px_rgba(0,0,0,0.03),inset_0_0_0_1px_rgba(255,255,255,0.8)] hover:shadow-[0_4px_8px_rgba(0,0,0,0.06),inset_0_0_0_1px_rgba(255,255,255,0.9)] transition-all duration-300 ease-out text-neutral-ink/60 hover:text-neutral-ink"
              style={noDragStyle}
              aria-label="Open left sidebar"
            >
              <ChevronLast className="w-4 h-4 transition-transform duration-300 group-hover:scale-110" />
            </button>
          </div>
        )}

        {/* Tabs */}
        <Tab name="math.md" isActive />
        <Tab name="scratchpad.txt" />

        {/* Add tab button */}
        <button
          className="w-6 h-6 flex items-center justify-center text-muted-text hover:text-swiss-red rounded hover:bg-gray-50 transition-colors ml-1"
          style={noDragStyle}
        >
          <Plus className="w-4 h-4" />
        </button>

        {/* Spacer */}
        <div className="flex-1" />

        {/* Right collapsed area: open toggle */}
        {isRightCollapsed && (
          <div className="flex items-center pl-3 border-l border-border-gray ml-2">
            <button
              onClick={toggleRight}
              className="group relative flex items-center justify-center w-8 h-8 rounded-full bg-white/50 hover:bg-white/80 backdrop-blur-sm border border-black/5 shadow-[0_2px_5px_rgba(0,0,0,0.03),inset_0_0_0_1px_rgba(255,255,255,0.8)] hover:shadow-[0_4px_8px_rgba(0,0,0,0.06),inset_0_0_0_1px_rgba(255,255,255,0.9)] transition-all duration-300 ease-out text-neutral-ink/60 hover:text-neutral-ink"
              style={noDragStyle}
              aria-label="Open right sidebar"
            >
              <ChevronFirst className="w-4 h-4 transition-transform duration-300 group-hover:scale-110" />
            </button>
          </div>
        )}
      </div>

      {/* Editor content */}
      <div className="flex-1 overflow-y-auto p-8 text-neutral-ink">
        <div className="prose max-w-none">
          {longText.split('\n\n').map((para, i) => (
            <p key={i} className="mb-4">
              {para}
            </p>
          ))}
        </div>
      </div>
    </div>
  )
}
