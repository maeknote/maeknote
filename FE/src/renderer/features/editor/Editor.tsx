import { ChevronLast, ChevronFirst, FileText, Circle } from 'lucide-react'
import { useLayout } from '@renderer/context'
import { EditorPane } from './components/EditorPane'
import { useTestFile } from './hooks/useTestFile'

export function Editor() {
  const { isLeftCollapsed, isRightCollapsed, toggleLeft, toggleRight } = useLayout()
  const { content, isDirty, handleUpdate, handleSave } = useTestFile()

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

        {/* Current file tab (static for now) */}
        <div
          className="relative flex items-center gap-1.5 px-3 py-1 bg-white rounded-t-md border-t border-x border-border-gray text-text-main cursor-default min-w-[100px] justify-center shadow-sm"
          style={noDragStyle}
        >
          <FileText className="w-3.5 h-3.5 text-swiss-red" />
          <span className="text-xs font-medium">sample.md</span>
          {/* Dirty indicator */}
          {isDirty && (
            <Circle className="w-2 h-2 fill-gray-400 text-gray-400 ml-0.5" />
          )}
          {/* Active tab bottom line cover */}
          <div className="absolute bottom-[-1px] left-0 right-0 h-[2px] bg-white z-10" />
        </div>

        {/* Spacer */}
        <div className="flex-1" />

        {/* Save hint */}
        <span className="text-xs text-muted-text" style={noDragStyle}>
          ⌘S to save
        </span>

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
      <div className="flex-1 overflow-hidden">
        <EditorPane
          initialContent={content}
          onUpdate={handleUpdate}
          onSave={handleSave}
        />
      </div>
    </div>
  )
}
