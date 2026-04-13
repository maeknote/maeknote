/**
 * DatabaseTimelineView - Horizontal Gantt-style timeline view.
 *
 * Renders rows as horizontal bars on a scrollable time axis.
 * - date columns: single-day dot/bar
 * - date-range columns: start–end span bar
 * Rows without dates appear in an "Unscheduled" section below.
 */

import { useCallback, useMemo, useRef, useState, useEffect, type ReactElement } from 'react'
import {
  format,
  addDays,
  subDays,
  differenceInCalendarDays,
  startOfDay,
  eachDayOfInterval,
  isToday,
  min as dateMin,
  max as dateMax
} from 'date-fns'
import { GanttChart, ZoomIn, ZoomOut } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import type { DatabaseColumnSchema, DatabaseRow } from '@shared/types'
import { useDatabaseView } from './hooks/useDatabaseView'
import { useWorkspaceStore } from '../explorer/stores/workspaceStore'
import { NotePopupModal } from './components/NotePopupModal'

interface DatabaseTimelineViewProps {
  databaseFolderPath: string
}

type ZoomLevel = 'day' | 'week' | 'month'

interface ZoomConfig {
  dayWidth: number
  headerFormat: string
  label: string
}

const ZOOM_CONFIGS: Record<ZoomLevel, ZoomConfig> = {
  day: { dayWidth: 48, headerFormat: 'dd', label: 'Day' },
  week: { dayWidth: 24, headerFormat: 'dd', label: 'Week' },
  month: { dayWidth: 8, headerFormat: 'dd', label: 'Month' }
}

const ROW_HEIGHT = 32
const ROW_GAP = 2
const HEADER_HEIGHT = 48
const SIDEBAR_WIDTH = 200
const TIMELINE_PADDING_DAYS = 7

interface ParsedRowDate {
  row: DatabaseRow
  start: Date
  end: Date
}

function parseDateValue(
  row: DatabaseRow,
  column: DatabaseColumnSchema
): { start: Date; end: Date } | null {
  const raw = row.yamlData[column.name]
  if (!raw) return null

  if (column.type === 'date-range') {
    const obj = raw as { start?: string | null; end?: string | null }
    const s = obj?.start ? new Date(obj.start) : null
    const e = obj?.end ? new Date(obj.end) : null
    if (s && !isNaN(s.getTime())) {
      return {
        start: startOfDay(s),
        end: e && !isNaN(e.getTime()) ? startOfDay(e) : startOfDay(s)
      }
    }
    return null
  }

  // Single date column
  if (typeof raw === 'string') {
    const d = new Date(raw)
    if (!isNaN(d.getTime())) {
      return { start: startOfDay(d), end: startOfDay(d) }
    }
  }
  return null
}

function resolveRowFilePath(rootPath: string, folderPath: string, fileName: string): string {
  return `${rootPath}/${folderPath}/${fileName}`
}

export function DatabaseTimelineView({
  databaseFolderPath
}: DatabaseTimelineViewProps): ReactElement {
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const { meta, rows, reload } = useDatabaseView(databaseFolderPath)

  const [zoom, setZoom] = useState<ZoomLevel>('week')
  const [popupFilePath, setPopupFilePath] = useState<string | null>(null)
  const timelineRef = useRef<HTMLDivElement>(null)

  // Find the date/date-range column
  const dateColumn = useMemo<DatabaseColumnSchema | null>(() => {
    if (!meta) return null
    const dbEntry = useWorkspaceStore
      .getState()
      .databases.find((d) => d.id === meta.id)
    const configDateId =
      dbEntry?.viewConfig?.type === 'timeline' ? dbEntry.viewConfig.config.dateColumnId : null
    if (configDateId) {
      const col = meta.schema.find((c) => c.id === configDateId)
      if (col) return col
    }
    return (
      meta.schema.find((c) => c.type === 'date-range') ??
      meta.schema.find((c) => c.type === 'date') ??
      null
    )
  }, [meta])

  // Parse row dates
  const { scheduled, unscheduled } = useMemo(() => {
    const scheduled: ParsedRowDate[] = []
    const unscheduled: DatabaseRow[] = []

    if (!dateColumn) return { scheduled, unscheduled }

    for (const row of rows) {
      const parsed = parseDateValue(row, dateColumn)
      if (parsed) {
        scheduled.push({ row, ...parsed })
      } else {
        unscheduled.push(row)
      }
    }

    return { scheduled, unscheduled }
  }, [rows, dateColumn])

  // Calculate the time range for the timeline
  const { timelineStart, timelineEnd, totalDays } = useMemo(() => {
    if (scheduled.length === 0) {
      const today = startOfDay(new Date())
      return {
        timelineStart: subDays(today, 14),
        timelineEnd: addDays(today, 30),
        totalDays: 44
      }
    }

    const allStarts = scheduled.map((s) => s.start)
    const allEnds = scheduled.map((s) => s.end)
    const earliest = dateMin(allStarts)
    const latest = dateMax(allEnds)

    const timelineStart = subDays(earliest, TIMELINE_PADDING_DAYS)
    const timelineEnd = addDays(latest, TIMELINE_PADDING_DAYS)
    const totalDays = differenceInCalendarDays(timelineEnd, timelineStart) + 1

    return { timelineStart, timelineEnd, totalDays }
  }, [scheduled])

  const zoomConfig = ZOOM_CONFIGS[zoom]
  const totalWidth = totalDays * zoomConfig.dayWidth

  // Generate header ticks
  const headerDays = useMemo(() => {
    return eachDayOfInterval({ start: timelineStart, end: timelineEnd })
  }, [timelineStart, timelineEnd])

  // Group header days into month labels
  const monthLabels = useMemo(() => {
    const labels: { month: string; startIdx: number; span: number }[] = []
    let currentMonth = ''
    for (let i = 0; i < headerDays.length; i++) {
      const month = format(headerDays[i], 'MMM yyyy')
      if (month !== currentMonth) {
        labels.push({ month, startIdx: i, span: 1 })
        currentMonth = month
      } else {
        labels[labels.length - 1].span++
      }
    }
    return labels
  }, [headerDays])

  // Scroll to today on mount
  useEffect(() => {
    const el = timelineRef.current
    if (!el) return
    const todayOffset = differenceInCalendarDays(new Date(), timelineStart)
    const scrollTarget = todayOffset * zoomConfig.dayWidth - el.clientWidth / 3
    el.scrollLeft = Math.max(0, scrollTarget)
  }, [timelineStart, zoomConfig.dayWidth])

  const handleRowClick = useCallback(
    (row: DatabaseRow) => {
      if (!rootPath || !meta) return
      setPopupFilePath(resolveRowFilePath(rootPath, meta.folderPath, row.fileName))
    },
    [rootPath, meta]
  )

  const cycleZoom = useCallback((direction: 'in' | 'out') => {
    const levels: ZoomLevel[] = ['month', 'week', 'day']
    setZoom((current) => {
      const idx = levels.indexOf(current)
      if (direction === 'in') return levels[Math.min(idx + 1, levels.length - 1)]
      return levels[Math.max(idx - 1, 0)]
    })
  }, [])

  // No date column — show setup prompt
  if (!dateColumn) {
    return (
      <div className="flex h-full items-center justify-center text-muted-text">
        <div className="flex flex-col items-center gap-3">
          <GanttChart className="w-10 h-10 opacity-40" />
          <p className="text-sm font-medium">Timeline View</p>
          <p className="text-xs opacity-60">
            Add a Date or Date Range column to enable Timeline view
          </p>
        </div>
      </div>
    )
  }

  const todayOffset = differenceInCalendarDays(new Date(), timelineStart)

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="flex items-center justify-between px-4 py-1.5 shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-text">{dateColumn.name}</span>
          <span className="text-xs text-muted-text">&middot;</span>
          <span className="text-xs text-muted-text">{scheduled.length} scheduled</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => cycleZoom('out')}
            className="w-6 h-6 flex items-center justify-center rounded text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
            title="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-xs text-muted-text w-12 text-center">{zoomConfig.label}</span>
          <button
            onClick={() => cycleZoom('in')}
            className="w-6 h-6 flex items-center justify-center rounded text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
            title="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Timeline body */}
      <div className="flex-1 overflow-hidden flex">
        {/* Sidebar: row names */}
        <div
          className="shrink-0 overflow-y-auto border-r border-default"
          style={{ width: SIDEBAR_WIDTH }}
        >
          <div style={{ height: HEADER_HEIGHT }} className="border-b border-default" />
          {scheduled.map(({ row }) => {
            const title = row.fileName.replace(/\.md$/, '')
            return (
              <button
                key={row.id}
                onClick={() => handleRowClick(row)}
                className="w-full text-left px-3 text-xs text-neutral-ink truncate hover:bg-surface-overlay transition-colors"
                style={{ height: ROW_HEIGHT + ROW_GAP }}
                title={title}
              >
                {title}
              </button>
            )
          })}
        </div>

        {/* Scrollable timeline */}
        <div ref={timelineRef} className="flex-1 overflow-auto">
          <div style={{ width: totalWidth, position: 'relative' }}>
            {/* Time header */}
            <div
              className="sticky top-0 z-10 bg-surface-primary border-b border-default"
              style={{ height: HEADER_HEIGHT }}
            >
              {/* Month labels row */}
              <div className="flex h-1/2">
                {monthLabels.map((m) => (
                  <div
                    key={`${m.month}-${m.startIdx}`}
                    className="text-[10px] font-medium text-muted-text flex items-center px-1 border-r border-default/30"
                    style={{ width: m.span * zoomConfig.dayWidth }}
                  >
                    {m.month}
                  </div>
                ))}
              </div>
              {/* Day labels row */}
              <div className="flex h-1/2">
                {headerDays.map((day, i) => {
                  const today = isToday(day)
                  const isMonday = day.getDay() === 1
                  const isFirstOfMonth = day.getDate() === 1
                  return (
                    <div
                      key={i}
                      className={cn(
                        'text-[9px] flex items-center justify-center border-r border-default/20',
                        today && 'bg-accent-primary/10 font-bold text-accent-primary',
                        !today && 'text-muted-text',
                        (isMonday || isFirstOfMonth) && 'border-r-default/50'
                      )}
                      style={{ width: zoomConfig.dayWidth }}
                    >
                      {zoomConfig.dayWidth >= 16 ? format(day, zoomConfig.headerFormat) : ''}
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Bars */}
            <div style={{ position: 'relative' }}>
              {scheduled.map(({ row, start, end }, i) => {
                const startOffset = differenceInCalendarDays(start, timelineStart)
                const duration = differenceInCalendarDays(end, start) + 1
                const left = startOffset * zoomConfig.dayWidth
                const width = Math.max(duration * zoomConfig.dayWidth, zoomConfig.dayWidth)
                const top = i * (ROW_HEIGHT + ROW_GAP) + ROW_GAP / 2

                return (
                  <button
                    key={row.id}
                    onClick={() => handleRowClick(row)}
                    className="absolute rounded-md bg-accent-primary/70 hover:bg-accent-primary/90 transition-colors cursor-pointer flex items-center px-2 overflow-hidden"
                    style={{
                      left,
                      top,
                      width,
                      height: ROW_HEIGHT
                    }}
                    title={row.fileName.replace(/\.md$/, '')}
                  >
                    <span className="text-[11px] text-white font-medium truncate">
                      {row.fileName.replace(/\.md$/, '')}
                    </span>
                  </button>
                )
              })}

              {/* Today line */}
              {todayOffset >= 0 && todayOffset <= totalDays && (
                <div
                  className="absolute top-0 bottom-0 w-px bg-red-500 z-5 pointer-events-none"
                  style={{
                    left: todayOffset * zoomConfig.dayWidth + zoomConfig.dayWidth / 2,
                    height: scheduled.length * (ROW_HEIGHT + ROW_GAP) || HEADER_HEIGHT
                  }}
                />
              )}

              {/* Ensure minimum height */}
              <div
                style={{
                  height: Math.max(
                    scheduled.length * (ROW_HEIGHT + ROW_GAP),
                    200
                  )
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Unscheduled rows */}
      {unscheduled.length > 0 && (
        <div className="shrink-0 border-t border-default px-4 py-2 max-h-[120px] overflow-y-auto">
          <p className="text-xs font-medium text-muted-text mb-1">
            Unscheduled ({unscheduled.length})
          </p>
          <div className="flex flex-wrap gap-1">
            {unscheduled.map((row) => {
              const title = row.fileName.replace(/\.md$/, '')
              return (
                <button
                  key={row.id}
                  onClick={() => handleRowClick(row)}
                  className="px-2 py-1 text-xs rounded-md bg-surface-overlay text-muted-text hover:text-neutral-ink transition-colors"
                >
                  {title}
                </button>
              )
            })}
          </div>
        </div>
      )}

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
