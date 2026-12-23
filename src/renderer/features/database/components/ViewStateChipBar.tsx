// ViewStateChipBar - Active sort/filter summary pills above the table.
//
// Renders nothing when no sort or filter is active, so the table area
// doesn't take up extra vertical space in the common "clean view" case.
// Each chip shows a compact human summary and an `×` button that removes
// that single rule. A trailing "Clear all" button wipes everything.

import type { ReactElement } from 'react'
import { ArrowDown, ArrowUp, Filter, X } from 'lucide-react'
import type { DatabaseColumnSchema, DatabaseFilterCondition, DatabaseSortRule } from '@shared/types'
import { operatorLabel } from '../utils/filterOperators'

// ========================================
// Chips
// ========================================

export function SortChip({
  column,
  rule,
  onRemove
}: {
  column: DatabaseColumnSchema
  rule: DatabaseSortRule
  onRemove: () => void
}): ReactElement {
  const Arrow = rule.direction === 'desc' ? ArrowDown : ArrowUp
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--glass-border)] bg-surface-overlay/60 pl-2 pr-1 py-0.5 text-[11px] text-neutral-ink">
      <Arrow className="h-3 w-3 text-muted-text" />
      <span className="truncate max-w-[120px]">{column.name}</span>
      <button
        type="button"
        onClick={onRemove}
        className="icon-button"
        aria-label={`Remove sort on ${column.name}`}
      >
        <X className="h-2.5 w-2.5" />
      </button>
    </span>
  )
}

export function FilterChip({
  column,
  condition,
  onRemove
}: {
  column: DatabaseColumnSchema
  condition: DatabaseFilterCondition
  onRemove: () => void
}): ReactElement {
  const valueText = formatConditionValue(condition)
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--glass-border)] bg-surface-overlay/60 pl-2 pr-1 py-0.5 text-[11px] text-neutral-ink">
      <Filter className="h-3 w-3 text-muted-text" />
      <span className="truncate max-w-[220px]">
        <span className="font-medium">{column.name}</span>
        <span className="text-muted-text">
          {' '}
          · {operatorLabel(condition.operator).toLowerCase()}
        </span>
        {valueText && <span className="text-muted-text"> · {valueText}</span>}
      </span>
      <button
        type="button"
        onClick={onRemove}
        className="icon-button"
        aria-label={`Remove filter on ${column.name}`}
      >
        <X className="h-2.5 w-2.5" />
      </button>
    </span>
  )
}

/** Compact string summary of a condition's value payload. */
function formatConditionValue(cond: DatabaseFilterCondition): string {
  const v = cond.value
  if (v === null || v === undefined || v === '') return ''
  if (Array.isArray(v)) {
    const first = v[0]
    const second = v[1]
    const fmt = (x: unknown): string =>
      x === null || x === undefined || x === '' ? '?' : String(x)
    if (v.length === 2) return `${fmt(first)} – ${fmt(second)}`
    return v.map(fmt).join(', ')
  }
  if (typeof v === 'string') {
    return v.length > 24 ? `${v.slice(0, 24)}…` : v
  }
  return String(v)
}
