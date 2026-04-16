// KanbanCard — single draggable card. Pure presentation + hover actions.
//
// Drag mechanics are owned by @hello-pangea/dnd via the <Draggable> wrapper
// passed in from KanbanLane. This file renders the card body only.

import { type ReactElement } from 'react'
import { ExternalLink, Maximize2 } from 'lucide-react'
import type { DraggableProvided, DraggableStateSnapshot } from '@hello-pangea/dnd'
import type { DatabaseColumnSchema, DatabaseRow } from '@shared/types'
import { cn } from '@renderer/lib/utils'
import { coerceList, coerceText } from '../utils/cellFormat'

interface KanbanCardProps {
  row: DatabaseRow
  previewColumns: DatabaseColumnSchema[]
  provided: DraggableProvided
  snapshot: DraggableStateSnapshot
  onOpenAsPage: (row: DatabaseRow) => void
  onOpenInPopup: (row: DatabaseRow) => void
}

function rowTitle(fileName: string): string {
  return fileName.endsWith('.md') ? fileName.slice(0, -3) : fileName
}

interface PreviewField {
  name: string
  display: string
  isChip: boolean
}

function buildPreviews(row: DatabaseRow, previewColumns: DatabaseColumnSchema[]): PreviewField[] {
  const previews: PreviewField[] = []
  for (const col of previewColumns) {
    if (previews.length >= 2) break
    const raw = row.yamlData[col.name]
    if (raw === undefined || raw === null || raw === '') continue

    if (col.type === 'select') {
      const text = coerceText(raw)
      if (text) previews.push({ name: col.name, display: text, isChip: true })
    } else if (col.type === 'multi-select') {
      const items = coerceList(raw)
      if (items.length > 0) {
        previews.push({ name: col.name, display: items.join(', '), isChip: true })
      }
    } else if (col.type === 'text') {
      const text = coerceText(raw)
      if (text) previews.push({ name: col.name, display: text, isChip: false })
    }
  }
  return previews
}

export function KanbanCard({
  row,
  previewColumns,
  provided,
  snapshot,
  onOpenAsPage,
  onOpenInPopup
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
            <div key={p.name} className="min-w-0">
              {p.isChip ? (
                <span className="inline-flex items-center rounded-full bg-surface-overlay px-2 py-0.5 text-[11px] text-neutral-ink truncate max-w-full">
                  {p.display}
                </span>
              ) : (
                <p className="text-xs text-muted-text truncate">{p.display}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
