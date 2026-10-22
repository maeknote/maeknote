import { parseISO, startOfDay } from 'date-fns'
import type { DatabaseColumnSchema, DatabaseRow } from '@shared/types'

/** A date without a time is a local calendar day, including west of UTC. */
export function parseTimelineRowDate(
  row: DatabaseRow,
  column: DatabaseColumnSchema
): { start: Date; end: Date } | null {
  const raw = row.yamlData[column.name]
  const range =
    column.type === 'date-range' && raw && typeof raw === 'object'
      ? (raw as { start?: unknown; end?: unknown })
      : null
  const startText = range ? range.start : raw
  if (typeof startText !== 'string') return null
  const start = startOfDay(parseISO(startText))
  if (Number.isNaN(start.getTime())) return null
  const end = typeof range?.end === 'string' ? startOfDay(parseISO(range.end)) : start
  return { start, end: Number.isNaN(end.getTime()) || end < start ? start : end }
}
