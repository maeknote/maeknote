/**
 * DatabaseCalendarView - Monthly calendar grid view for databases with a
 * date or date-range column.
 *
 * Multi-day events render as horizontal card bars that span their full range
 * across day cells (Google Calendar style). Bars are absolute-positioned in
 * a per-week overlay so they cross cell boundaries; lane assignment stacks
 * overlapping events vertically.
 */

import { useCallback, useMemo, useState, type DragEvent, type ReactElement } from 'react'
import {
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  format,
  parseISO,
  addMonths,
  subMonths,
  isSameMonth,
  isToday
} from 'date-fns'
import { Calendar, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import type { DatabaseColumnSchema, DatabaseRow } from '@shared/types'
import { useDatabaseView } from './hooks/useDatabaseView'
import { useWorkspaceStore } from '../explorer/stores/workspaceStore'
import { NotePopupModal } from './components/NotePopupModal'
import { coerceDateString, parseDateRange } from './utils/cellFormat'
import { computeCalendarDropValue } from './utils/calendarDrag'
import { layoutCalendarWeeks, type CalendarRowDates } from './utils/calendarLayout'

const ROW_DRAG_MIME = 'application/x-maek-row-id'

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const BAR_HEIGHT = 20
const BAR_GAP = 2
const DAY_HEADER_HEIGHT = 26
const MIN_WEEK_HEIGHT = 100

interface DatabaseCalendarViewProps {
  databaseFolderPath: string
}

function resolveRowFilePath(rootPath: string, folderPath: string, fileName: string): string {
  return `${rootPath}/${folderPath}/${fileName}`
}

function parseRowDates(
  row: DatabaseRow,
  column: DatabaseColumnSchema,
  columnType: 'date' | 'date-range'
): CalendarRowDates | null {
  if (columnType === 'date') {
    const key = coerceDateString(row.yamlData[column.name])
    if (!key) return null
    const d = parseISO(key)
    return { row, start: d, end: d }
  }
  const range = parseDateRange(row.yamlData[column.name])
  if (!range.start) return null
  const start = parseISO(range.start)
  const end = range.end ? parseISO(range.end) : start
  return { row, start, end }
}

function chunkIntoWeeks(days: Date[]): Date[][] {
  const out: Date[][] = []
  for (let i = 0; i < days.length; i += 7) out.push(days.slice(i, i + 7))
  return out
}

export function DatabaseCalendarView({
  databaseFolderPath
}: DatabaseCalendarViewProps): ReactElement {
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const { meta, rows, addRow, updateCell, reload, suspendWatcher, resumeWatcher } =
    useDatabaseView(databaseFolderPath)

  const [currentMonth, setCurrentMonth] = useState(() => startOfMonth(new Date()))
  const [popupFilePath, setPopupFilePath] = useState<string | null>(null)
  const [draggingRowId, setDraggingRowId] = useState<string | null>(null)
  const [hoverDayKey, setHoverDayKey] = useState<string | null>(null)

  // Find the date column to use (date preferred over date-range).
  const dateColumn = useMemo<DatabaseColumnSchema | null>(() => {
    if (!meta) return null
    const dbEntry = useWorkspaceStore.getState().databases.find((d) => d.id === meta.id)
    const configDateId =
      dbEntry?.viewConfig?.type === 'calendar' ? dbEntry.viewConfig.config.dateColumnId : null
    if (configDateId) {
      const col = meta.schema.find((c) => c.id === configDateId)
      if (col) return col
    }
    return (
      meta.schema.find((c) => c.type === 'date') ??
      meta.schema.find((c) => c.type === 'date-range') ??
      null
    )
  }, [meta])

  const dateColumnType = dateColumn?.type as 'date' | 'date-range' | undefined

  // Build the calendar grid days (always full weeks: Sun..Sat).
  const calendarDays = useMemo(() => {
    const monthStart = startOfMonth(currentMonth)
    const monthEnd = endOfMonth(currentMonth)
    const gridStart = startOfWeek(monthStart)
    const gridEnd = endOfWeek(monthEnd)
    return eachDayOfInterval({ start: gridStart, end: gridEnd })
  }, [currentMonth])

  const weeks = useMemo(() => chunkIntoWeeks(calendarDays), [calendarDays])

  // Parse rows into {start, end} events; rows without a usable date go to unscheduled.
  const { events, unscheduled } = useMemo(() => {
    const events: CalendarRowDates[] = []
    const unscheduled: DatabaseRow[] = []
    if (!dateColumn || !dateColumnType) return { events, unscheduled }

    for (const row of rows) {
      const parsed = parseRowDates(row, dateColumn, dateColumnType)
      if (parsed) events.push(parsed)
      else unscheduled.push(row)
    }
    return { events, unscheduled }
  }, [rows, dateColumn, dateColumnType])

  const weekLayouts = useMemo(() => layoutCalendarWeeks(weeks, events), [weeks, events])

  const handleRowClick = useCallback(
    (row: DatabaseRow) => {
      if (!rootPath || !meta) return
      setPopupFilePath(resolveRowFilePath(rootPath, meta.folderPath, row.fileName))
    },
    [rootPath, meta]
  )

  const handleDayClick = useCallback(
    async (day: Date) => {
      if (!dateColumn || !dateColumnType) return
      const newRow = await addRow()
      if (!newRow) return
      const dayKey = format(day, 'yyyy-MM-dd')
      const value = dateColumnType === 'date-range' ? { start: dayKey, end: dayKey } : dayKey
      await updateCell(newRow.id, dateColumn.name, value)
    },
    [addRow, updateCell, dateColumn, dateColumnType]
  )

  const handleChipDragStart = useCallback(
    (row: DatabaseRow) => (e: DragEvent<HTMLElement>) => {
      e.stopPropagation()
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData(ROW_DRAG_MIME, row.id)
      // Some browsers require non-empty text/plain for the drag image to render.
      e.dataTransfer.setData('text/plain', row.id)
      setDraggingRowId(row.id)
      suspendWatcher()
    },
    [suspendWatcher]
  )

  const handleChipDragEnd = useCallback(() => {
    setDraggingRowId(null)
    setHoverDayKey(null)
    resumeWatcher()
  }, [resumeWatcher])

  const handleDayDragOver = useCallback(
    (key: string) => (e: DragEvent<HTMLDivElement>) => {
      // While a row drag is active, always allow drop and highlight. We don't
      // gate on dataTransfer.types here because some browsers (and Electron
      // builds) don't reliably surface custom MIME types during dragover —
      // the source rowId is verified at drop time below.
      if (draggingRowId === null) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setHoverDayKey((prev) => (prev === key ? prev : key))
    },
    [draggingRowId]
  )

  const handleDayDragLeave = useCallback(
    (key: string) => () => {
      setHoverDayKey((prev) => (prev === key ? null : prev))
    },
    []
  )

  const handleDayDrop = useCallback(
    (key: string) => async (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault()
      setHoverDayKey(null)
      if (!dateColumn || !dateColumnType) return

      // Prefer the rowId from the active drag state (always available from
      // dragstart), with dataTransfer as a fallback in case state hasn't
      // propagated through React yet.
      const rowId = draggingRowId ?? e.dataTransfer.getData(ROW_DRAG_MIME)
      if (!rowId) return

      const row = rows.find((r) => r.id === rowId)
      if (!row) return

      const next = computeCalendarDropValue(dateColumnType, row.yamlData[dateColumn.name], key)
      if (next === null) return
      await updateCell(rowId, dateColumn.name, next)
    },
    [dateColumn, dateColumnType, draggingRowId, rows, updateCell]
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
          <p className="text-xs opacity-60">
            Add a Date or Date Range column to enable Calendar view
          </p>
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
            <div key={day} className="text-center text-xs font-medium text-muted-text py-1.5">
              {day}
            </div>
          ))}
        </div>

        {/* Weeks */}
        <div className="space-y-px">
          {weekLayouts.map((week, wi) => {
            const weekHeight = Math.max(
              MIN_WEEK_HEIGHT,
              DAY_HEADER_HEIGHT + week.lanesUsed * (BAR_HEIGHT + BAR_GAP) + BAR_GAP
            )

            return (
              <div
                key={wi}
                className="grid grid-cols-7 gap-px relative"
                style={{ minHeight: weekHeight, gridAutoRows: '1fr' }}
              >
                {/* Day cells (background, day number, drop target) */}
                {week.days.map((day) => {
                  const key = format(day, 'yyyy-MM-dd')
                  const inMonth = isSameMonth(day, currentMonth)
                  const today = isToday(day)
                  const isHoverTarget = hoverDayKey === key
                  return (
                    <div
                      key={key}
                      onDragOver={handleDayDragOver(key)}
                      onDragLeave={handleDayDragLeave(key)}
                      onDrop={(e) => void handleDayDrop(key)(e)}
                      className={cn(
                        'rounded-md border border-transparent transition-colors group',
                        inMonth ? 'bg-surface' : 'bg-warm-vellum/40',
                        'hover:border-border-default/50',
                        isHoverTarget && 'border-maek-red bg-maek-red/5'
                      )}
                    >
                      <div className="flex items-center justify-between px-1 pt-1">
                        <span
                          className={cn(
                            'text-xs font-medium w-5 h-5 flex items-center justify-center rounded-full',
                            today && 'bg-maek-red text-white',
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
                    </div>
                  )
                })}

                {/* Event overlay: bars span days within the week, stacked by lane.
                    The overlay itself ignores pointer events; only the bars
                    (and the day cells underneath) are interactive. While a drag
                    is in flight, all bars become pointer-events:none so the
                    cell underneath the cursor can receive dragover. */}
                <div
                  className="absolute inset-x-0 pointer-events-none"
                  style={{ top: DAY_HEADER_HEIGHT }}
                >
                  {week.segments.map((seg) => {
                    const title = seg.row.fileName.replace(/\.md$/, '')
                    const isDragging = draggingRowId === seg.row.id
                    const span = seg.endDayIdx - seg.startDayIdx + 1
                    // Source bar must stay interactive so dragend reliably fires
                    // on it; other bars become transparent so cells underneath
                    // receive dragover during a drag.
                    const interactive = draggingRowId === null || isDragging
                    return (
                      <div
                        key={`${seg.row.id}-${wi}`}
                        role="button"
                        tabIndex={0}
                        draggable
                        onDragStart={handleChipDragStart(seg.row)}
                        onDragEnd={handleChipDragEnd}
                        onClick={() => handleRowClick(seg.row)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            handleRowClick(seg.row)
                          }
                        }}
                        className={cn(
                          'absolute text-left text-[11px] leading-tight px-2 truncate flex items-center cursor-grab active:cursor-grabbing transition-colors shadow-sm select-none',
                          'bg-maek-red text-white hover:bg-maek-red/90',
                          seg.isStart ? 'rounded-l-md' : 'rounded-l-none',
                          seg.isEnd ? 'rounded-r-md' : 'rounded-r-none',
                          isDragging && 'opacity-40',
                          interactive ? 'pointer-events-auto' : 'pointer-events-none'
                        )}
                        style={{
                          left: `calc(${(seg.startDayIdx / 7) * 100}% + 2px)`,
                          width: `calc(${(span / 7) * 100}% - 4px)`,
                          top: seg.lane * (BAR_HEIGHT + BAR_GAP),
                          height: BAR_HEIGHT
                        }}
                        title={title}
                      >
                        <span className="truncate pointer-events-none">
                          {seg.isStart ? title : '↪ ' + title}
                        </span>
                      </div>
                    )
                  })}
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
                const isDragging = draggingRowId === row.id
                return (
                  <div
                    key={row.id}
                    role="button"
                    tabIndex={0}
                    draggable
                    onDragStart={handleChipDragStart(row)}
                    onDragEnd={handleChipDragEnd}
                    onClick={() => handleRowClick(row)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        handleRowClick(row)
                      }
                    }}
                    className={cn(
                      'px-2 py-1 text-xs rounded-md bg-surface-overlay text-muted-text hover:text-neutral-ink hover:bg-surface-overlay/80 transition-colors cursor-grab active:cursor-grabbing select-none',
                      isDragging && 'opacity-40'
                    )}
                  >
                    {title}
                  </div>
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
