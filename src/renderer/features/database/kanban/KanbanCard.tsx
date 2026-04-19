// KanbanCard — single draggable card. Pure presentation + hover actions.
//
// Drag mechanics are owned by @hello-pangea/dnd via the <Draggable> wrapper
// passed in from KanbanLane. This file renders the card body only.

import { type MouseEvent, type ReactElement } from 'react'
import { Check, ExternalLink, Maximize2, Minus } from 'lucide-react'
import type { DraggableProvided, DraggableStateSnapshot } from '@hello-pangea/dnd'
import type { DatabaseColumnSchema, DatabaseRow } from '@shared/types'
import { cn } from '@renderer/lib/utils'
import { coerceBoolean, coerceList, formatDisplay, isEmpty } from '../utils/cellFormat'

interface KanbanCardProps {
  row: DatabaseRow
  previewColumns: DatabaseColumnSchema[]
  provided: DraggableProvided
  snapshot: DraggableStateSnapshot
  onOpenAsPage: (row: DatabaseRow) => void
  onOpenInPopup: (row: DatabaseRow) => void
  onContextMenu?: (e: MouseEvent) => void
}

function rowTitle(fileName: string): string {
  return fileName.endsWith('.md') ? fileName.slice(0, -3) : fileName
}

type PreviewKind = 'chip' | 'text' | 'chip-list' | 'boolean'

interface PreviewField {
  id: string
  name: string
  kind: PreviewKind
  /** For 'text' and 'chip' kinds. */
  display?: string
  /** For 'chip-list' kind (multi-select). */
  items?: string[]
  /** For 'boolean' kind. */
  checked?: boolean
}

function buildPreviews(row: DatabaseRow, previewColumns: DatabaseColumnSchema[]): PreviewField[] {
  const fields: PreviewField[] = []
  for (const col of previewColumns) {
    const raw = row.yamlData[col.name]
    if (isEmpty(raw, col.type)) continue

    if (col.type === 'select') {
      const text = formatDisplay(col, raw)
      if (text) fields.push({ id: col.id, name: col.name, kind: 'chip', display: text })
    } else if (col.type === 'multi-select') {
      const items = coerceList(raw)
      if (items.length > 0) {
        fields.push({ id: col.id, name: col.name, kind: 'chip-list', items })
      }
    } else if (col.type === 'boolean') {
      fields.push({ id: col.id, name: col.name, kind: 'boolean', checked: coerceBoolean(raw) })
    } else {
      const text = formatDisplay(col, raw)
      if (text) fields.push({ id: col.id, name: col.name, kind: 'text', display: text })
    }
  }
  return fields
}

export function KanbanCard({
  row,
  previewColumns,
  provided,
  snapshot,
  onOpenAsPage,
  onOpenInPopup,
  onContextMenu
}: KanbanCardProps): ReactElement {
  const previews = buildPreviews(row, previewColumns)

  return (
    <div
      // `provided.innerRef` is a callback ref from @hello-pangea/dnd, not a
      // React ref object — the react-hooks/refs lint rule misclassifies it.
      /* eslint-disable-next-line react-hooks/refs */
      ref={provided.innerRef}
      /* eslint-disable-next-line react-hooks/refs */
      {...provided.draggableProps}
      /* eslint-disable-next-line react-hooks/refs */
      {...provided.dragHandleProps}
      onContextMenu={onContextMenu}
      className={cn(
        'group/card relative rounded-lg border border-[var(--glass-border)] bg-surface p-3',
        'hover:border-[var(--color-input-border-focus)] hover:shadow-sm',
        'min-w-0 select-none',
        snapshot.isDragging && 'shadow-lg ring-1 ring-[var(--color-input-border-focus)]'
      )}
    >
      <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5 opacity-0 pointer-events-none group-hover/card:opacity-100 group-hover/card:pointer-events-auto transition-opacity">
        <div className="group/btn relative">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onOpenAsPage(row)
            }}
            className="title-cell-action-btn"
            aria-label="Open in new tab"
          >
            <ExternalLink className="h-3 w-3" />
          </button>
          <span className="pointer-events-none absolute top-full left-1/2 z-10 mt-1.5 -translate-x-1/2 whitespace-nowrap rounded-md bg-neutral-800 px-2 py-1 text-xs text-white opacity-0 transition-opacity group-hover/btn:opacity-100 dark:bg-neutral-700">
            Open in new tab
          </span>
        </div>
        <div className="group/btn relative">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onOpenInPopup(row)
            }}
            className="title-cell-action-btn"
            aria-label="Open in center peek"
          >
            <Maximize2 className="h-3 w-3" />
          </button>
          <span className="pointer-events-none absolute top-full left-1/2 z-10 mt-1.5 -translate-x-1/2 whitespace-nowrap rounded-md bg-neutral-800 px-2 py-1 text-xs text-white opacity-0 transition-opacity group-hover/btn:opacity-100 dark:bg-neutral-700">
            Open in center peek
          </span>
        </div>
      </div>

      <p className="text-sm font-medium text-neutral-ink truncate pr-12">
        {rowTitle(row.fileName)}
      </p>

      {previews.length > 0 && (
        <div className="mt-1.5 flex flex-col gap-1">
          {previews.map((p) => (
            <div key={p.id} className="min-w-0">
              {p.kind === 'chip' && (
                <span className="inline-flex items-center rounded-full bg-surface-overlay px-2 py-0.5 text-[11px] text-neutral-ink truncate max-w-full">
                  {p.display}
                </span>
              )}
              {p.kind === 'chip-list' && (
                <div className="flex flex-wrap gap-1 min-w-0">
                  {p.items!.map((item, idx) => (
                    <span
                      key={`${p.id}-${idx}`}
                      className="inline-flex items-center rounded-full bg-surface-overlay px-2 py-0.5 text-[11px] text-neutral-ink truncate max-w-full"
                    >
                      {item}
                    </span>
                  ))}
                </div>
              )}
              {p.kind === 'boolean' && (
                <div className="flex items-center gap-1 text-xs text-muted-text">
                  <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border border-default bg-surface-overlay text-neutral-ink">
                    {p.checked ? <Check className="h-3 w-3" /> : <Minus className="h-3 w-3" />}
                  </span>
                  <span className="truncate">{p.name}</span>
                </div>
              )}
              {p.kind === 'text' && <p className="text-xs text-muted-text truncate">{p.display}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
