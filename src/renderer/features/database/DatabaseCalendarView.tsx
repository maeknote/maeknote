/**
 * DatabaseCalendarView - Monthly calendar grid view for databases with a date column.
 *
 * Displays rows on their date in a standard 7-column monthly grid.
 * Rows without a date value appear in an "Unscheduled" section below.
 */

import { useCallback, useMemo, useState, type ReactElement } from 'react'
import {
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  format,
  addMonths,
  subMonths,
  isSameMonth,
  isToday,
} from 'date-fns'
import { Calendar, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import type { DatabaseColumnSchema, DatabaseRow } from '@shared/types'
import { useDatabaseView } from './hooks/useDatabaseView'
import { useWorkspaceStore } from '../explorer/stores/workspaceStore'
import { NotePopupModal } from './components/NotePopupModal'

interface DatabaseCalendarViewProps {
  databaseFolderPath: string
}

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MAX_VISIBLE_PER_CELL = 3

function parseDateString(value: unknown): Date | null {
  if (!value || typeof value !== 'string') return null
  const d = new Date(value)
  return isNaN(d.getTime()) ? null : d
}

function resolveRowFilePath(rootPath: string, folderPath: string, fileName: string): string {
  return `${rootPath}/${folderPath}/${fileName}`
}

export function DatabaseCalendarView({
  databaseFolderPath
}: DatabaseCalendarViewProps): ReactElement {
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const { meta, rows, addRow, updateCell, reload } = useDatabaseView(databaseFolderPath)

  const [currentMonth, setCurrentMonth] = useState(() => startOfMonth(new Date()))
  const [popupFilePath, setPopupFilePath] = useState<string | null>(null)

  // Find the date column to use
  const dateColumn = useMemo<DatabaseColumnSchema | null>(() => {
    if (!meta) return null
    const dbEntry = useWorkspaceStore
      .getState()
      .databases.find((d) => d.id === meta.id)
    const configDateId =
      dbEntry?.viewConfig?.type === 'calendar' ? dbEntry.viewConfig.config.dateColumnId : null
    if (configDateId) {
      const col = meta.schema.find((c) => c.id === configDateId)
      if (col) return col
    }
    return meta.schema.find((c) => c.type === 'date') ?? null
  }, [meta])

  // Build the calendar grid days
  const calendarDays = useMemo(() => {
    const monthStart = startOfMonth(currentMonth)
    const monthEnd = endOfMonth(currentMonth)
    const gridStart = startOfWeek(monthStart)
    const gridEnd = endOfWeek(monthEnd)
    return eachDayOfInterval({ start: gridStart, end: gridEnd })
  }, [currentMonth])

  // Map rows to dates
  const { dateMap, unscheduled } = useMemo(() => {
    const dateMap = new Map<string, DatabaseRow[]>()
    const unscheduled: DatabaseRow[] = []

    if (!dateColumn) return { dateMap, unscheduled }

    for (const row of rows) {
      const dateVal = parseDateString(row.yamlData[dateColumn.name])
      if (dateVal) {
        const key = format(dateVal, 'yyyy-MM-dd')
        if (!dateMap.has(key)) dateMap.set(key, [])
        dateMap.get(key)!.push(row)
      } else {
        unscheduled.push(row)
      }
    }

    return { dateMap, unscheduled }
  }, [rows, dateColumn])

  const handleRowClick = useCallback(
    (row: DatabaseRow) => {
      if (!rootPath || !meta) return
      setPopupFilePath(resolveRowFilePath(rootPath, meta.folderPath, row.fileName))
    },
    [rootPath, meta]
  )

  const handleDayClick = useCallback(
    async (day: Date) => {
      if (!dateColumn) return
      const newRow = await addRow()
      if (newRow) {
        await updateCell(newRow.id, dateColumn.name, format(day, 'yyyy-MM-dd'))
      }
    },
    [addRow, updateCell, dateColumn]
  )

  const goToPreviousMonth = useCallback(() => {
    setCurrentMonth((m) => subMonths(m, 1))
  }, [])

  const goToNextMonth = useCallback(() => {
    setCurrentMonth((m) => addMonths(m, 1))
  }, [])

  const goToToday = useCallback(() => {
    setCurrentMonth(startOfMonth(new Date()))
  }, [])

  // No date column — show setup prompt
  if (!dateColumn) {
    return (
      <div className="flex h-full items-center justify-center text-muted-text">
        <div className="flex flex-col items-center gap-3">
          <Calendar className="w-10 h-10 opacity-40" />
          <p className="text-sm font-medium">Calendar View</p>
          <p className="text-xs opacity-60">Add a Date column to enable Calendar view</p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-2 shrink-0">
        <div className="flex items-center gap-2">
          <button
            onClick={goToPreviousMonth}
            className="w-7 h-7 flex items-center justify-center rounded-md text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <h2 className="text-sm font-semibold text-neutral-ink min-w-[140px] text-center">
            {format(currentMonth, 'MMMM yyyy')}
          </h2>
          <button
            onClick={goToNextMonth}
            className="w-7 h-7 flex items-center justify-center rounded-md text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            onClick={goToToday}
            className="ml-2 px-2 py-1 text-xs font-medium text-muted-text hover:text-neutral-ink hover:bg-surface-overlay rounded-md transition-colors"
          >
            Today
          </button>
        </div>
        <div className="text-xs text-muted-text">
          {rows.length} rows &middot; {dateColumn.name}
        </div>
      </div>

      {/* Calendar Grid */}
      <div className="flex-1 overflow-auto px-3 pb-3">
        {/* Weekday headers */}
        <div className="grid grid-cols-7 gap-px mb-px">
          {WEEKDAY_LABELS.map((day) => (
            <div
              key={day}
              className="text-center text-xs font-medium text-muted-text py-1.5"
            >
              {day}
            </div>
          ))}
        </div>

        {/* Day cells */}
        <div className="grid grid-cols-7 gap-px">
          {calendarDays.map((day) => {
            const key = format(day, 'yyyy-MM-dd')
            const dayRows = dateMap.get(key) ?? []
            const inMonth = isSameMonth(day, currentMonth)
            const today = isToday(day)
            const visibleRows = dayRows.slice(0, MAX_VISIBLE_PER_CELL)
            const overflowCount = dayRows.length - MAX_VISIBLE_PER_CELL

            return (
              <div
                key={key}
                className={cn(
                  'min-h-[90px] p-1 rounded-md border border-transparent',
                  inMonth ? 'bg-surface-primary' : 'bg-surface-secondary/30',
                  'hover:border-border-default/50 transition-colors group'
                )}
              >
                {/* Day number */}
                <div className="flex items-center justify-between mb-0.5">
                  <span
                    className={cn(
                      'text-xs font-medium w-5 h-5 flex items-center justify-center rounded-full',
                      today && 'bg-accent-primary text-white',
                      !today && inMonth && 'text-neutral-ink',
                      !today && !inMonth && 'text-muted-text/40'
                    )}
                  >
                    {format(day, 'd')}
                  </span>
                  <button
                    onClick={() => void handleDayClick(day)}
                    className="w-4 h-4 flex items-center justify-center rounded text-muted-text hover:text-neutral-ink opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Add row"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>

                {/* Row chips */}
                <div className="space-y-0.5">
                  {visibleRows.map((row) => {
                    const title = row.fileName.replace(/\.md$/, '')
                    return (
                      <button
                        key={row.id}
                        onClick={() => handleRowClick(row)}
                        className="w-full text-left px-1.5 py-0.5 text-[11px] leading-tight rounded bg-accent-primary/10 text-accent-primary hover:bg-accent-primary/20 truncate transition-colors"
                      >
                        {title}
                      </button>
                    )
                  })}
                  {overflowCount > 0 && (
                    <span className="text-[10px] text-muted-text px-1.5">
                      +{overflowCount} more
                    </span>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        {/* Unscheduled rows */}
        {unscheduled.length > 0 && (
          <div className="mt-3 pt-3 border-t border-default">
            <p className="text-xs font-medium text-muted-text mb-1.5">
              Unscheduled ({unscheduled.length})
            </p>
            <div className="flex flex-wrap gap-1">
              {unscheduled.map((row) => {
                const title = row.fileName.replace(/\.md$/, '')
                return (
                  <button
                    key={row.id}
                    onClick={() => handleRowClick(row)}
                    className="px-2 py-1 text-xs rounded-md bg-surface-overlay text-muted-text hover:text-neutral-ink hover:bg-surface-overlay/80 transition-colors"
                  >
                    {title}
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>

      {/* Note popup modal */}
      {popupFilePath && (
        <NotePopupModal
          filePath={popupFilePath}
          onClose={() => setPopupFilePath(null)}
          onSaved={() => void reload()}
        />
      )}
    </div>
  )
}
