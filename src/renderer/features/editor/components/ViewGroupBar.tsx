import type { ReactElement } from 'react'
import { Plus, X } from 'lucide-react'
import { useTabStore } from '../stores/tabStore'

export function ViewGroupBar(): ReactElement {
  const groups = useTabStore((state) => state.viewGroups)
  const activeId = useTabStore((state) => state.activeViewGroupId)
  const store = useTabStore.getState
  return (
    <div
      className="flex shrink-0 items-center gap-1 overflow-x-auto bg-warm-vellum px-2 py-1"
      aria-label="View groups"
    >
      {groups.map((group) => (
        <div
          key={group.id}
          className="flex items-center rounded-md"
          style={{ background: group.id === activeId ? 'var(--color-input-bg)' : undefined }}
        >
          <button
            type="button"
            className="px-2 py-1 text-xs"
            aria-pressed={group.id === activeId}
            onClick={() => store().activateViewGroup(group.id)}
          >
            {group.title}
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={`Close ${group.title} view group`}
            onClick={() => store().closeViewGroup(group.id)}
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ))}
      {!groups.some((group) => group.id === activeId) && (
        <span className="px-2 text-xs text-muted-text">Current view</span>
      )}
      <button
        type="button"
        className="icon-button"
        aria-label="Save view and create another view group"
        disabled={groups.length >= 50}
        onClick={() => {
          store().saveViewGroup()
          useTabStore.setState({ activeViewGroupId: `view-${crypto.randomUUID()}`, splitSizes: {} })
          store().setSplitLayout('single')
          store().saveViewGroup()
        }}
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
