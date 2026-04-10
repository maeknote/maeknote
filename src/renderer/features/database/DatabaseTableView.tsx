// DatabaseTableView - General-purpose table view for a database folder.
//
// Layout contract:
//   - Top: a lightweight status strip (row count + loading/error)
//   - Middle: the table grid
//     · Leading sticky column: row hover handle (delete button)
//     · Column headers open an inline dropdown for editing
//     · Trailing "+" header adds a new column at the end
//     · Data cells are inline-editable
//   - Bottom (tfoot): per-column aggregations + a "+ New row" full-width button
//
// The database name is rendered/edited by the editor's TitleBar above this
// component, so this view only owns the table and its immediate affordances.

import { useCallback, useMemo, useRef, useState, type ReactElement, type MouseEvent } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, Filter, Loader2, Plus, Trash2 } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import type {
  DatabaseAggregation,
  DatabaseColumnSchema,
  DatabaseColumnType,
  DatabaseFilterCondition,
  DatabaseViewState,
  NumberFormat,
  SortDirection
} from '@shared/types'
import { EMPTY_VIEW_STATE } from '@shared/types'
import type { FloatingMenuPosition } from '@renderer/shared/components'
import { useDatabaseView } from './hooks/useDatabaseView'
import { Cell } from './components/Cell'
import { ColumnHeaderMenu } from './components/ColumnHeaderMenu'
import { ViewStateChipBar } from './components/ViewStateChipBar'
import { computeAggregation, getAggregationOptions } from './utils/aggregation'
import { applyFilter } from './utils/filterEvaluator'
import { applySort } from './utils/rowSort'
import { isOperatorAllowed } from './utils/filterOperators'

interface DatabaseTableViewProps {
  /** Absolute path of the database folder (doubles as the tab id). */
  databaseFolderPath: string
}

const TYPE_BADGE: Record<DatabaseColumnType, string> = {
  text: 'Aa',
  number: '#',
  boolean: '☑',
  date: '📅',
  'date-range': '↔',
  select: '⌄',
  'multi-select': '⌄⌄',
  list: '≡'
}

export function DatabaseTableView({ databaseFolderPath }: DatabaseTableViewProps): ReactElement {
  const { meta, rows, isLoading, error, addRow, deleteRow, updateCell, updateSchema } =
    useDatabaseView(databaseFolderPath)

  // Column header dropdown state: which column is open, and where to anchor the menu.
  const [openColumnId, setOpenColumnId] = useState<string | null>(null)
  const [menuPosition, setMenuPosition] = useState<FloatingMenuPosition | null>(null)
  // Refs to column header buttons so the FloatingMenu positioning ignores outside-click
  // on the anchor itself.
  const columnButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map())

  const columns = useMemo(() => {
    if (!meta) return []
    return [...meta.schema].sort((a, b) => a.order - b.order)
  }, [meta])

  // --- Sort + filter view state (session-local for Phase 1) ---
  //
  // Kept as plain React state rather than in the workspace store because
  // these are pure display concerns and there's only one DatabaseTableView
  // instance per open database tab. Phase 2 will swap this for a persisted
  // round-trip via `databases.view_state_json` without changing the
  // pipeline below.
  const [viewState, setViewState] = useState<DatabaseViewState>(EMPTY_VIEW_STATE)

  // Newly added rows bypass the filter so an empty row the user just
  // created doesn't immediately disappear. The whitelist is a ref — it
  // doesn't need to trigger re-renders because `addRow` already calls
  // `reload()` which drives a re-render via the rows array.
  const pendingRowIds = useRef<Set<string>>(new Set())

  // The `pendingRowIds` ref is intentionally *not* a memo dependency —
  // changes to it should not invalidate the filter pipeline on their own;
  // they only take effect on the next natural re-render (new row triggers
  // `reload()`). Access the ref inside the callback rather than during
  // render to keep the exhaustive-deps check happy.
  const filteredRows = useMemo(() => {
    /* eslint-disable-next-line react-hooks/refs */
    const pending = pendingRowIds.current
    return applyFilter(rows, columns, viewState.filter, pending)
  }, [rows, columns, viewState.filter])

  const visibleRows = useMemo(
    () => applySort(filteredRows, columns, viewState.sort),
    [filteredRows, columns, viewState.sort]
  )

  // Fast lookup helpers so the header icons and ColumnHeaderMenu don't need
  // to re-scan the viewState arrays on every render.
  const sortByColumnId = useMemo(() => {
    const map = new Map<string, SortDirection>()
    for (const rule of viewState.sort) map.set(rule.columnId, rule.direction)
    return map
  }, [viewState.sort])

  const filterByColumnId = useMemo(() => {
    const map = new Map<string, DatabaseFilterCondition>()
    for (const cond of viewState.filter.conditions) map.set(cond.columnId, cond)
    return map
  }, [viewState.filter.conditions])

  // --- viewState mutators ---

  /**
   * Set (or clear) the sort rule for one column. Passing `null` clears it.
   * Phase 1 is single-column sort, so any existing rule is replaced.
   */
  const setSortForColumn = useCallback(
    (columnId: string, direction: SortDirection | null): void => {
      setViewState((prev) => {
        if (direction === null) {
          return { ...prev, sort: prev.sort.filter((r) => r.columnId !== columnId) }
        }
        return { ...prev, sort: [{ columnId, direction }] }
      })
    },
    []
  )

  const setFilterForColumn = useCallback((next: DatabaseFilterCondition): void => {
    setViewState((prev) => {
      const without = prev.filter.conditions.filter((c) => c.columnId !== next.columnId)
      return {
        ...prev,
        filter: { ...prev.filter, conditions: [...without, next] }
      }
    })
  }, [])

  const clearFilterForColumn = useCallback((columnId: string): void => {
    setViewState((prev) => ({
      ...prev,
      filter: {
        ...prev.filter,
        conditions: prev.filter.conditions.filter((c) => c.columnId !== columnId)
      }
    }))
  }, [])

  const clearAllViewState = useCallback((): void => {
    setViewState(EMPTY_VIEW_STATE)
  }, [])

  /**
   * Add a new row and register its id in `pendingRowIds` so it bypasses
   * the current filter for this session. Without this, a new empty row
   * would immediately disappear whenever any filter is active.
   *
   * Declared before the early return so the hook order stays stable
   * between the loading and loaded branches.
   */
  const handleAddRow = useCallback(async (): Promise<void> => {
    const newRow = await addRow()
    if (newRow) {
      pendingRowIds.current.add(newRow.id)
    }
  }, [addRow])

  if (!meta) {
    return (
      <div className="h-full flex items-center justify-center text-muted-text text-sm">
        {isLoading ? (
          <span className="flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading database…
          </span>
        ) : (
          'This folder is not registered as a database.'
        )}
      </div>
    )
  }

  const handleCellCommit =
    (rowId: string, columnName: string) =>
    (value: unknown): void => {
      void updateCell(rowId, columnName, value)
    }

  const handleAggregationChange = async (
    column: DatabaseColumnSchema,
    aggregation: DatabaseAggregation
  ): Promise<void> => {
    const nextSchema = columns.map((c) => (c.id === column.id ? { ...c, aggregation } : c))
    await updateSchema(nextSchema)
  }

  const openColumnMenu = (event: MouseEvent<HTMLButtonElement>, columnId: string): void => {
    const rect = event.currentTarget.getBoundingClientRect()
    setMenuPosition({ x: rect.left, y: rect.bottom })
    setOpenColumnId(columnId)
  }

  const closeColumnMenu = (): void => {
    setOpenColumnId(null)
    setMenuPosition(null)
  }

  const handleColumnRename = async (columnId: string, newName: string): Promise<void> => {
    const nextSchema = columns.map((c) => (c.id === columnId ? { ...c, name: newName } : c))
    await updateSchema(nextSchema)
  }

  const handleColumnTypeChange = async (
    columnId: string,
    newType: DatabaseColumnType
  ): Promise<void> => {
    const nextSchema = columns.map((c) => {
      if (c.id !== columnId) return c
      const next: DatabaseColumnSchema = { ...c, type: newType }
      // Clean up fields that no longer apply to the new type so stale config
      // doesn't linger in schema_json.
      if (newType !== 'select' && newType !== 'multi-select') delete next.options
      if (newType !== 'number') delete next.numberFormat
      // If the current aggregation is not valid for the new type, reset it.
      if (next.aggregation) {
        const validAggs = getAggregationOptions(newType).map((o) => o.value)
        if (!validAggs.includes(next.aggregation)) {
          next.aggregation = 'none'
        }
      }
      return next
    })
    await updateSchema(nextSchema)

    // Drop any filter on this column whose operator is no longer applicable
    // to the new type. Sort comparators are type-aware and stay valid, so
    // we leave sort rules alone.
    setViewState((prev) => {
      const nextConditions = prev.filter.conditions.filter((c) => {
        if (c.columnId !== columnId) return true
        return isOperatorAllowed(newType, c.operator)
      })
      if (nextConditions.length === prev.filter.conditions.length) return prev
      return { ...prev, filter: { ...prev.filter, conditions: nextConditions } }
    })
  }

  const handleColumnNumberFormatChange = async (
    columnId: string,
    format: NumberFormat
  ): Promise<void> => {
    const nextSchema = columns.map((c) => (c.id === columnId ? { ...c, numberFormat: format } : c))
    await updateSchema(nextSchema)
  }

  const handleColumnOptionsChange = async (
    columnId: string,
    nextOptions: string[]
  ): Promise<void> => {
    const nextSchema = columns.map((c) => (c.id === columnId ? { ...c, options: nextOptions } : c))
    await updateSchema(nextSchema)
  }

  /** Add a single new option to a select / multi-select column. Used by cell editors. */
  const handleAddOptionToColumn = (columnId: string, newOption: string): void => {
    const target = columns.find((c) => c.id === columnId)
    if (!target) return
    const existing = target.options ?? []
    if (existing.includes(newOption)) return
    void handleColumnOptionsChange(columnId, [...existing, newOption])
  }

  const handleColumnDelete = async (columnId: string): Promise<void> => {
    const nextSchema = columns
      .filter((c) => c.id !== columnId)
      .map((c, idx) => ({ ...c, order: idx }))
    await updateSchema(nextSchema)

    // Strip any sort/filter referring to the deleted column so the chip bar
    // and pipeline stay coherent.
    setViewState((prev) => ({
      sort: prev.sort.filter((r) => r.columnId !== columnId),
      filter: {
        ...prev.filter,
        conditions: prev.filter.conditions.filter((c) => c.columnId !== columnId)
      }
    }))
  }

  /** Pick a unique default name for a newly added column. */
  const generateColumnName = (): string => {
    const existingNames = new Set(columns.map((c) => c.name))
    let counter = columns.length + 1
    let name = `Column ${counter}`
    while (existingNames.has(name)) {
      counter += 1
      name = `Column ${counter}`
    }
    return name
  }

  const handleAddColumn = async (): Promise<void> => {
    const nextSchema: DatabaseColumnSchema[] = [
      ...columns,
      {
        id: crypto.randomUUID(),
        name: generateColumnName(),
        type: 'text',
        order: columns.length
      }
    ]
    await updateSchema(nextSchema)
  }

  /** Insert a new column adjacent to `targetColumnId`. */
  const handleInsertColumn = async (
    targetColumnId: string,
    position: 'left' | 'right'
  ): Promise<void> => {
    const targetIdx = columns.findIndex((c) => c.id === targetColumnId)
    if (targetIdx === -1) return
    const insertIdx = position === 'left' ? targetIdx : targetIdx + 1

    const newColumn: DatabaseColumnSchema = {
      id: crypto.randomUUID(),
      name: generateColumnName(),
      type: 'text',
      order: 0 // overwritten right below
    }

    const nextSchema = [...columns]
    nextSchema.splice(insertIdx, 0, newColumn)
    // Re-number `order` for all columns after the insertion to keep them dense.
    const reordered = nextSchema.map((c, idx) => ({ ...c, order: idx }))
    await updateSchema(reordered)
  }

  const activeColumn =
    openColumnId !== null ? (columns.find((c) => c.id === openColumnId) ?? null) : null

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Status strip */}
      <div className="flex items-center gap-2 px-6 py-2 text-xs text-muted-text">
        {isLoading ? (
          <span className="flex items-center gap-1.5">
            <Loader2 className="h-3 w-3 animate-spin" />
            Syncing…
          </span>
        ) : filteredRows.length !== rows.length ? (
          <span>
            {visibleRows.length} of {rows.length} rows
          </span>
        ) : (
          <span>
            {rows.length} {rows.length === 1 ? 'row' : 'rows'}
          </span>
        )}
      </div>

      {/* Active sort / filter summary — renders nothing when empty. */}
      <ViewStateChipBar
        columns={columns}
        viewState={viewState}
        onRemoveSort={(columnId) => setSortForColumn(columnId, null)}
        onRemoveFilter={clearFilterForColumn}
        onClearAll={clearAllViewState}
      />

      {error && (
        <div className="mx-6 mb-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-500">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="flex-1 overflow-auto">
        <table className="w-full border-collapse">
          {/*
           * Border convention: borders are attached to data cells only — never to
           * <tr> rows or to the leading handle / trailing "+" columns. This keeps
           * the sticky handle area visually empty and lets horizontal lines start
           * cleanly at the first data column.
           */}
          <thead className="sticky top-0 z-[2] bg-surface">
            <tr>
              {/* Leading sticky handle cell — intentionally borderless */}
              <th className="sticky left-0 z-[3] w-8 bg-surface" aria-hidden="true" />
              {columns.map((col, idx) => {
                const sortDir = sortByColumnId.get(col.id)
                const hasFilter = filterByColumnId.has(col.id)
                return (
                  <th
                    key={col.id}
                    className={cn(
                      'p-0 text-left border-b border-[var(--glass-border)]',
                      // Drop the right border on the rightmost data column so the
                      // table edge doesn't show a stray vertical line.
                      idx < columns.length - 1 && 'border-r'
                    )}
                  >
                    <button
                      ref={(el) => {
                        if (el) columnButtonRefs.current.set(col.id, el)
                        else columnButtonRefs.current.delete(col.id)
                      }}
                      type="button"
                      onClick={(e) => openColumnMenu(e, col.id)}
                      className="flex w-full items-center gap-1.5 px-3 py-2.5 text-left hover:bg-surface-overlay/60 transition-colors"
                    >
                      <span className="inline-flex h-4 min-w-4 items-center justify-center rounded bg-surface-overlay px-1 text-[10px] font-semibold text-muted-text">
                        {TYPE_BADGE[col.type]}
                      </span>
                      <span className="truncate text-xs font-medium text-neutral-ink">
                        {col.name}
                      </span>
                      {/* Sort / filter indicators — shown when this column
                          participates in the current view state. */}
                      {sortDir === 'asc' && (
                        <ArrowUp className="h-3 w-3 shrink-0 text-muted-text" aria-hidden="true" />
                      )}
                      {sortDir === 'desc' && (
                        <ArrowDown
                          className="h-3 w-3 shrink-0 text-muted-text"
                          aria-hidden="true"
                        />
                      )}
                      {hasFilter && (
                        <Filter className="h-3 w-3 shrink-0 text-muted-text" aria-hidden="true" />
                      )}
                    </button>
                  </th>
                )
              })}
              {/* Trailing "+ add column" header — borderless.
                  The tooltip is anchored to the trigger's right edge so it
                  extends LEFTWARD into the table area instead of bleeding past
                  the table's right edge. A centered tooltip would extend
                  ~40px beyond the right edge, which the wrapper's
                  `overflow-auto` would treat as horizontal overflow and force
                  a scrollbar even when the table itself fits the container. */}
              <th className="p-0 w-10">
                <div className="group relative">
                  <button
                    type="button"
                    onClick={() => void handleAddColumn()}
                    className="flex h-full w-full items-center justify-center py-2.5 text-muted-text hover:bg-surface-overlay/60 hover:text-neutral-ink transition-colors"
                    aria-label="Add column"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                  <span className="pointer-events-none absolute top-full right-0 z-10 mt-1.5 whitespace-nowrap rounded-md bg-neutral-800 px-2 py-1 text-xs text-white opacity-0 transition-opacity group-hover:opacity-100 dark:bg-neutral-700">
                    Add column
                  </span>
                </div>
              </th>
            </tr>
          </thead>

          <tbody>
            {columns.length === 0 && (
              <tr>
                <td className="py-10 text-center text-sm text-muted-text">
                  No columns yet. Click the <Plus className="inline h-3 w-3" /> above to add one.
                </td>
              </tr>
            )}

            {columns.length > 0 && rows.length === 0 && !isLoading && (
              <tr>
                <td
                  colSpan={columns.length + 2}
                  className="py-8 text-center text-sm text-muted-text"
                >
                  No rows yet.
                </td>
              </tr>
            )}

            {columns.length > 0 && rows.length > 0 && visibleRows.length === 0 && (
              <tr>
                <td
                  colSpan={columns.length + 2}
                  className="py-8 text-center text-sm text-muted-text"
                >
                  No rows match the current filter.
                </td>
              </tr>
            )}

            {visibleRows.map((row) => (
              <tr key={row.id} className="group hover:bg-surface-overlay/40 transition-colors">
                {/* Leading row handle — borderless, sticky so it stays visible */}
                <td className="sticky left-0 z-[1] w-8 bg-surface align-middle group-hover:bg-surface-overlay/40">
                  <button
                    type="button"
                    onClick={() => void deleteRow(row.id)}
                    className="mx-auto flex h-6 w-6 items-center justify-center rounded-md text-muted-text opacity-0 transition-opacity hover:bg-red-500/10 hover:text-red-500 group-hover:opacity-100"
                    aria-label="Delete row"
                    title="Delete row"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
                {columns.map((col, idx) => (
                  <td
                    key={col.id}
                    className={cn(
                      'relative align-top h-9 border-b border-[var(--glass-border)]/60',
                      idx < columns.length - 1 && 'border-r'
                    )}
                  >
                    <Cell
                      column={col}
                      value={row.yamlData[col.name]}
                      onCommit={handleCellCommit(row.id, col.name)}
                      onAddOption={(opt) => handleAddOptionToColumn(col.id, opt)}
                    />
                  </td>
                ))}
                {/* Trailing spacer cell — borderless */}
                <td className="w-10" aria-hidden="true" />
              </tr>
            ))}
          </tbody>

          {columns.length > 0 && (
            <tfoot>
              {/*
               * Statistics row — always rendered when columns exist (even with zero
               * rows) so that the "+ New row" affordance in the leading handle cell
               * is reachable. Borders match the header row (top + vertical, full
               * opacity), no bottom border. Trailing right border is dropped on the
               * rightmost data cell to keep the table edge clean.
               */}
              <tr className="bg-surface-overlay/30">
                {/* Leading handle cell — hosts the persistent "+ New row" button. */}
                <td className="sticky left-0 z-[1] w-8 bg-surface-overlay/30 align-middle">
                  <div className="group relative mx-auto flex h-6 w-6 items-center justify-center">
                    <button
                      type="button"
                      onClick={() => void handleAddRow()}
                      className="flex h-6 w-6 items-center justify-center rounded-md text-muted-text hover:bg-surface-overlay hover:text-neutral-ink transition-colors"
                      aria-label="New row"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                    <span className="pointer-events-none absolute left-full top-1/2 z-10 ml-1.5 -translate-y-1/2 whitespace-nowrap rounded-md bg-neutral-800 px-2 py-1 text-xs text-white opacity-0 transition-opacity group-hover:opacity-100 dark:bg-neutral-700">
                      New row
                    </span>
                  </div>
                </td>
                {columns.map((col, idx) => {
                  const options = getAggregationOptions(col.type)
                  const aggregation = col.aggregation ?? 'none'
                  // Aggregation runs on the filtered row set so the stats
                  // reflect what the user is actually looking at.
                  const value = computeAggregation(filteredRows, col)
                  const isNone = aggregation === 'none'
                  const hasValue = !isNone && value !== ''
                  return (
                    <td
                      key={col.id}
                      className={cn(
                        'px-3 py-2 border-t border-[var(--glass-border)] text-xs',
                        idx < columns.length - 1 && 'border-r'
                      )}
                    >
                      <div className="flex items-center justify-end gap-1.5">
                        {hasValue && (
                          <span className="truncate font-medium text-neutral-ink">{value}</span>
                        )}
                        {isNone ? (
                          // 'None' state: show only a faint chevron, with an invisible
                          // native <select> overlaid for the click target. The popup
                          // still renders the option labels normally.
                          <span className="relative inline-flex h-3.5 w-3.5 items-center justify-center">
                            <ChevronDown className="h-3 w-3 text-muted-text/40 transition-colors group-hover:text-muted-text pointer-events-none" />
                            <select
                              value={aggregation}
                              onChange={(e) =>
                                void handleAggregationChange(
                                  col,
                                  e.target.value as DatabaseAggregation
                                )
                              }
                              className="absolute inset-0 cursor-pointer opacity-0"
                              aria-label={`Aggregation for ${col.name}`}
                            >
                              {options.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </span>
                        ) : (
                          <select
                            value={aggregation}
                            onChange={(e) =>
                              void handleAggregationChange(
                                col,
                                e.target.value as DatabaseAggregation
                              )
                            }
                            className="cursor-pointer bg-transparent text-[10px] text-muted-text outline-none transition-colors hover:text-neutral-ink"
                            aria-label={`Aggregation for ${col.name}`}
                          >
                            {options.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </td>
                  )
                })}
                {/* Borderless trailing cell */}
                <td className="w-10" aria-hidden="true" />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Column header dropdown — keyed on the column id so opening a different
          column remounts with a fresh draft state. */}
      {activeColumn && (
        <ColumnHeaderMenu
          key={activeColumn.id}
          isOpen={openColumnId !== null}
          position={menuPosition}
          column={activeColumn}
          sortRule={
            sortByColumnId.has(activeColumn.id)
              ? { columnId: activeColumn.id, direction: sortByColumnId.get(activeColumn.id)! }
              : null
          }
          filterCondition={filterByColumnId.get(activeColumn.id) ?? null}
          onClose={closeColumnMenu}
          onChangeName={(newName) => handleColumnRename(activeColumn.id, newName)}
          onChangeType={(newType) => handleColumnTypeChange(activeColumn.id, newType)}
          onChangeNumberFormat={(format) => handleColumnNumberFormatChange(activeColumn.id, format)}
          onChangeOptions={(opts) => handleColumnOptionsChange(activeColumn.id, opts)}
          onInsertLeft={() => handleInsertColumn(activeColumn.id, 'left')}
          onInsertRight={() => handleInsertColumn(activeColumn.id, 'right')}
          onSetSort={(direction) => setSortForColumn(activeColumn.id, direction)}
          onSetFilter={setFilterForColumn}
          onClearFilter={() => clearFilterForColumn(activeColumn.id)}
          onDelete={() => handleColumnDelete(activeColumn.id)}
        />
      )}
    </div>
  )
}
