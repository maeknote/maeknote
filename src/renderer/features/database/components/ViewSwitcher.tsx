import { useCallback, type ReactElement } from 'react'
import { Table, Columns3, GanttChart, Calendar } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import type { DatabaseViewType } from '@shared/types'

interface ViewSwitcherProps {
  activeView: DatabaseViewType
  onViewChange: (viewType: DatabaseViewType) => void
}

interface ViewOption {
  type: DatabaseViewType
  label: string
  icon: ReactElement
}

const VIEW_OPTIONS: ViewOption[] = [
  { type: 'table', label: 'Table', icon: <Table className="w-3.5 h-3.5" /> },
  { type: 'kanban', label: 'Kanban', icon: <Columns3 className="w-3.5 h-3.5" /> },
  { type: 'timeline', label: 'Timeline', icon: <GanttChart className="w-3.5 h-3.5" /> },
  { type: 'calendar', label: 'Calendar', icon: <Calendar className="w-3.5 h-3.5" /> }
]

export function ViewSwitcher({ activeView, onViewChange }: ViewSwitcherProps): ReactElement {
  const handleClick = useCallback(
    (type: DatabaseViewType) => {
      if (type !== activeView) onViewChange(type)
    },
    [activeView, onViewChange]
  )

  return (
    <div className="flex items-center gap-0.5 px-3 pt-1.5 pb-0.5">
      {VIEW_OPTIONS.map((opt) => (
        <button
          key={opt.type}
          onClick={() => handleClick(opt.type)}
          className={cn(
            'flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium transition-colors',
            opt.type === activeView
              ? 'bg-surface-overlay text-neutral-ink'
              : 'text-muted-text hover:text-neutral-ink hover:bg-surface-overlay/50'
          )}
        >
          {opt.icon}
          <span>{opt.label}</span>
        </button>
      ))}
    </div>
  )
}
