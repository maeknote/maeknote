import type { ReactElement } from 'react'
import { RotateCcw } from 'lucide-react'

interface TerminalToolbarProps {
  onRestart: () => void
}

export function TerminalToolbar({ onRestart }: TerminalToolbarProps): ReactElement {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-[#1a1a1a]/80">
      <button
        onClick={onRestart}
        className="flex items-center gap-2 px-3 py-1.5 text-xs text-muted-text hover:text-neutral-ink bg-black/30 hover:bg-black/50 rounded-md transition-colors"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        <span>Restart Terminal</span>
      </button>
    </div>
  )
}
