// Column list for the Filter and Sort menus. Short lists show as they are.
// Long lists (All notes has a column per frontmatter key) get a search box on
// top, show the first few columns, and a "Show N more" row for the rest.

import { useMemo, useState, type ReactElement, type ReactNode } from 'react'
import { Search } from 'lucide-react'
import { matchesAllWords, searchWords } from '@shared/searchWords'
import type { DatabaseColumnSchema } from '@shared/types'

/** Columns shown before "Show more"; also the size above which search appears. */
export const COLUMN_PICKER_LIMIT = 8

interface ColumnPickerListProps {
  columns: DatabaseColumnSchema[]
  /** Total columns in the menu, so search shows even when few are left to pick. */
  searchableCount?: number
  renderColumn: (column: DatabaseColumnSchema) => ReactNode
  empty?: ReactNode
}

export function ColumnPickerList({
  columns,
  searchableCount = columns.length,
  renderColumn,
  empty
}: ColumnPickerListProps): ReactElement {
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(false)
  const searchable = searchableCount > COLUMN_PICKER_LIMIT
  const words = useMemo(() => searchWords(query), [query])
  const searching = words.length > 0

  const matched = useMemo(
    () => (searching ? columns.filter((column) => matchesAllWords(column.name, words)) : columns),
    [columns, words, searching]
  )
  const visible = searching || expanded ? matched : matched.slice(0, COLUMN_PICKER_LIMIT)
  const hiddenCount = matched.length - visible.length

  return (
    <>
      {searchable && (
        <div className="px-2 pb-1">
          <label className="flex items-center gap-1.5 rounded-md bg-surface-overlay px-2 py-1">
            <Search className="h-3 w-3 shrink-0 text-muted-text" />
            <input
              type="text"
              value={query}
              autoFocus
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                // Escape clears the search first; a second Escape closes the menu.
                if (event.key === 'Escape' && query) {
                  event.stopPropagation()
                  setQuery('')
                }
              }}
              placeholder="Search columns"
              aria-label="Search columns"
              className="min-w-0 flex-1 bg-transparent text-xs text-neutral-ink outline-none placeholder:text-muted-text"
            />
          </label>
        </div>
      )}
      {matched.length === 0 ? (
        searching ? (
          <div className="px-3 py-1.5 text-[11px] text-muted-text">No matching columns</div>
        ) : (
          (empty ?? null)
        )
      ) : (
        <div className="max-h-72 overflow-y-auto">
          {visible.map((column) => renderColumn(column))}
          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="w-full px-3 py-1.5 text-left text-[11px] text-muted-text transition-colors hover:bg-surface-overlay hover:text-neutral-ink"
            >
              Show {hiddenCount} more
            </button>
          )}
        </div>
      )}
    </>
  )
}
