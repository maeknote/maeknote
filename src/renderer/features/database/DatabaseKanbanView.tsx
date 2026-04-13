// DatabaseKanbanView - Kanban board view for a database.
//
// Groups database rows into vertical lanes based on a select-type column.
// Each lane corresponds to one option value; rows with empty/unknown values
// land in "No Value". Supports drag-and-drop between lanes with optimistic
// status update, and adding new cards directly into a lane.

import { useCallback, useMemo, useState, useRef, type DragEvent, type ReactElement } from 'react'
import { ChevronDown, ExternalLink, Columns3, Loader2, Maximize2, Plus } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import type { DatabaseColumnSchema, DatabaseRow, ViewTypeConfig } from '@shared/types'
import { useDatabaseView } from './hooks/useDatabaseView'
import { useWorkspaceStore } from '../explorer/stores/workspaceStore'
import { NotePopupModal } from './components/NotePopupModal'
import { coerceText, coerceList } from './utils/cellFormat'

const UNCATEGORIZED = '__uncategorized__'

interface DatabaseKanbanViewProps {
  databaseFolderPath: string
}

/** Resolve the absolute path for a row's markdown file. */
function resolveRowFilePath(rootPath: string, folderPath: string, fileName: string): string {
  const base = folderPath ? `${rootPath}/${folderPath}` : rootPath
  return `${base}/${fileName}`
}

/** Strip the .md extension from a filename. */
function rowTitle(fileName: string): string {
  return fileName.endsWith('.md') ? fileName.slice(0, -3) : fileName
}

export function DatabaseKanbanView({ databaseFolderPath }: DatabaseKanbanViewProps): ReactElement {
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const {
    meta,
    rows,
    isLoading,
    error,
    addRow,
    updateCell,
    updateSchema,
    reload
  } = useDatabaseView(databaseFolderPath)

  const [popupFilePath, setPopupFilePath] = useState<string | null>(null)
  const [showGroupSelector, setShowGroupSelector] = useState(false)

  const columns = useMemo(() => {
    if (!meta) return []
    return [...meta.schema].sort((a, b) => a.order - b.order)
  }, [meta])

  // All select-type columns available for grouping.
  const selectColumns = useMemo(
    () => columns.filter((c) => c.type === 'select'),
    [columns]
  )

  // Reactive selector for the database entry (needed for viewConfig).
  const dbEntry = useWorkspaceStore((s) =>
    meta ? s.databases.find((d) => d.id === meta.id) : undefined
  )

  // Find the grouping column: prefer viewConfig binding, else first select column.
  const groupColumn = useMemo<DatabaseColumnSchema | null>(() => {
    if (!meta) return null
    const configGroupId =
      dbEntry?.viewConfig?.type === 'kanban' ? dbEntry.viewConfig.config.groupColumnId : null
    if (configGroupId) {
      const col = meta.schema.find((c) => c.id === configGroupId)
      if (col) return col
    }
    return meta.schema.find((c) => c.type === 'select') ?? null
  }, [meta, dbEntry])

  // Preview columns (exclude group column), max 3.
  const previewColumns = useMemo(
    () =>
      groupColumn
        ? columns.filter((c) => c.id !== groupColumn.id).slice(0, 3)
        : columns.slice(0, 3),
    [columns, groupColumn]
  )

  // Group rows into lanes by the grouping column value.
  const lanes = useMemo<{ key: string; label: string; rows: DatabaseRow[] }[]>(() => {
    if (!groupColumn) return []

    const sorted = [...rows].sort((a, b) => a.sortOrder - b.sortOrder)

    const options = groupColumn.options ?? []
    const grouped = new Map<string, DatabaseRow[]>()
    for (const opt of options) grouped.set(opt, [])
    grouped.set(UNCATEGORIZED, [])

    for (const row of sorted) {
      const rawValue = row.yamlData[groupColumn.name]
      const value = typeof rawValue === 'string' ? rawValue.trim() : ''
      if (value && grouped.has(value)) {
        grouped.get(value)!.push(row)
      } else {
        grouped.get(UNCATEGORIZED)!.push(row)
      }
    }

    return Array.from(grouped.entries()).map(([key, laneRows]) => ({
      key,
      label: key === UNCATEGORIZED ? 'No Value' : key,
      rows: laneRows
    }))
  }, [groupColumn, rows])

  // --- Open row as a new tab ---
  const openRowAsPage = useCallback(
    (row: DatabaseRow) => {
      const filePath = `${databaseFolderPath}/${row.fileName}`
      const parentName = databaseFolderPath.split('/').pop() ?? ''
      useWorkspaceStore.getState().setFileOpenIntent({
        fileId: filePath,
        fileName: row.fileName,
        parentName,
        mode: 'pin',
        kind: 'file'
      })
    },
    [databaseFolderPath]
  )

  // --- Open row in popup ---
  const openRowInPopup = useCallback(
    (row: DatabaseRow) => {
      if (!rootPath || !meta) return
      setPopupFilePath(resolveRowFilePath(rootPath, meta.folderPath, row.fileName))
    },
    [rootPath, meta]
  )

  // --- Add card to a specific lane ---
  const handleAddCard = useCallback(
    (laneKey: string) => {
      if (!groupColumn) return
      const value = laneKey === UNCATEGORIZED ? '' : laneKey
      void addRow({ [groupColumn.name]: value })
    },
    [groupColumn, addRow]
  )

  // --- Drag-and-drop between lanes ---
  const handleDropCard = useCallback(
    (rowId: string, targetLaneKey: string) => {
      if (!groupColumn) return
      const value = targetLaneKey === UNCATEGORIZED ? '' : targetLaneKey
      void updateCell(rowId, groupColumn.name, value)
    },
    [groupColumn, updateCell]
  )

  // --- Add new lane (append option to select column) ---
  const handleAddLane = useCallback(async () => {
    if (!groupColumn || !meta) return
    const existing = groupColumn.options ?? []
    let name = 'New Status'
    let counter = 1
    while (existing.includes(name)) {
      counter++
      name = `New Status ${counter}`
    }
    const updatedCol: DatabaseColumnSchema = {
      ...groupColumn,
      options: [...existing, name]
    }
    await updateSchema(meta.schema.map((c) => (c.id === groupColumn.id ? updatedCol : c)))
  }, [groupColumn, meta, updateSchema])

  // --- Change the grouping column ---
  const handleChangeGroupColumn = useCallback(
    async (columnId: string) => {
      if (!rootPath || !meta) return
      setShowGroupSelector(false)
      const viewConfig: ViewTypeConfig = {
        type: 'kanban',
        config: { groupColumnId: columnId }
      }
      await window.api.databaseUpdateViewType(rootPath, meta.id, 'kanban', viewConfig)
      const result = await window.api.databaseGetAll(rootPath)
      if (result.success) {
        useWorkspaceStore.getState().setDatabases(result.databases)
      }
    },
    [rootPath, meta]
  )

  // --- Fallback: no select column ---
  if (meta && !groupColumn) {
    return (
      <div className="flex h-full items-center justify-center text-muted-text">
        <div className="flex flex-col items-center gap-3">
          <Columns3 className="w-10 h-10 opacity-40" />
          <p className="text-sm font-medium">Kanban View</p>
          <p className="text-xs opacity-60">Add a Select column to enable Kanban grouping</p>
          <button
            onClick={async () => {
              if (!meta) return
              const newCol: DatabaseColumnSchema = {
                id: crypto.randomUUID(),
                name: 'Status',
                type: 'select',
                order: meta.schema.length,
                options: ['To Do', 'In Progress', 'Done']
              }
              await updateSchema([...meta.schema, newCol])
            }}
            className="mt-1 px-3 py-1.5 text-xs font-medium rounded-md bg-maek-red text-white hover:bg-maek-red/90 transition-colors"
          >
            Add Status Column
          </button>
        </div>
      </div>
    )
  }

  // --- Loading / error ---
  if (isLoading && rows.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-muted-text">
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex h-full items-center justify-center">
        <p className="text-sm text-red-500">{error}</p>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Status strip + group column selector */}
      <div className="flex items-center gap-3 px-4 py-1.5 text-xs text-muted-text shrink-0">
        <span>
          {rows.length} {rows.length === 1 ? 'card' : 'cards'}
        </span>
        {isLoading && <Loader2 className="w-3 h-3 animate-spin" />}

        {/* Group column selector — only shown when multiple select columns exist */}
        {selectColumns.length > 1 && groupColumn && (
          <div className="relative ml-auto">
            <button
              onClick={() => setShowGroupSelector((v) => !v)}
              className="flex items-center gap-1 px-2 py-0.5 rounded-md hover:bg-surface-overlay transition-colors text-xs text-muted-text"
            >
              <span className="opacity-60">Group by:</span>
              <span className="text-neutral-ink font-medium">{groupColumn.name}</span>
              <ChevronDown className="w-3 h-3" />
            </button>
            {showGroupSelector && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowGroupSelector(false)} />
                <div className="absolute right-0 top-full mt-1 z-50 glass-surface menu-container animate-menu-in min-w-[160px]">
                  {selectColumns.map((col) => (
                    <button
                      key={col.id}
                      onClick={() => void handleChangeGroupColumn(col.id)}
                      className={cn(
                        'w-full text-left px-3 py-1.5 text-xs transition-colors',
                        col.id === groupColumn.id
                          ? 'text-neutral-ink font-medium bg-surface-overlay'
                          : 'text-muted-text hover:text-neutral-ink hover:bg-surface-overlay'
                      )}
                    >
                      {col.name}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Board */}
      <div className="flex-1 overflow-x-auto overflow-y-hidden px-3 pb-3">
        <div className="flex gap-3 h-full">
          {lanes.map((lane) => (
            <Lane
              key={lane.key}
              laneKey={lane.key}
              label={lane.label}
              rows={lane.rows}
              previewColumns={previewColumns}
              onDropCard={handleDropCard}
              onAddCard={() => handleAddCard(lane.key)}
              onOpenAsPage={openRowAsPage}
              onOpenInPopup={openRowInPopup}
            />
          ))}

          {/* Add lane button */}
          <div className="flex items-start pt-2.5 shrink-0">
            <button
              onClick={() => void handleAddLane()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Lane
            </button>
          </div>
        </div>
      </div>

      {/* Note popup */}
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

// ──────────────────────────────────────────────────
// Lane sub-component
// ──────────────────────────────────────────────────

interface LaneProps {
  laneKey: string
  label: string
  rows: DatabaseRow[]
  previewColumns: DatabaseColumnSchema[]
  onDropCard: (rowId: string, targetLaneKey: string) => void
  onAddCard: () => void
  onOpenAsPage: (row: DatabaseRow) => void
  onOpenInPopup: (row: DatabaseRow) => void
}

function Lane({
  laneKey,
  label,
  rows,
  previewColumns,
  onDropCard,
  onAddCard,
  onOpenAsPage,
  onOpenInPopup
}: LaneProps): ReactElement {
  const [isDragOver, setIsDragOver] = useState(false)
  const dragCounterRef = useRef(0)

  const handleDragEnter = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    dragCounterRef.current += 1
    setIsDragOver(true)
  }, [])

  const handleDragLeave = useCallback(() => {
    dragCounterRef.current -= 1
    if (dragCounterRef.current <= 0) {
      dragCounterRef.current = 0
      setIsDragOver(false)
    }
  }, [])

  const handleDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
  }, [])

  const handleDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault()
      dragCounterRef.current = 0
      setIsDragOver(false)
      const rowId = e.dataTransfer.getData('application/x-kanban-row-id')
      if (rowId) onDropCard(rowId, laneKey)
    },
    [onDropCard, laneKey]
  )

  return (
    <div
      className={cn(
        'flex flex-col rounded-xl bg-[var(--color-surface-secondary,rgba(0,0,0,0.03))] min-w-[272px] w-[272px] max-h-full',
        isDragOver && 'ring-2 ring-maek-red/30'
      )}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {/* Header */}
      <div className="flex items-center gap-2 px-3 py-2.5 shrink-0">
        <span className="text-xs font-semibold text-neutral-ink truncate">{label}</span>
        <span className="text-xs text-muted-text">{rows.length}</span>
      </div>

      {/* Cards */}
      <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-1.5">
        {rows.map((row) => (
          <Card
            key={row.id}
            row={row}
            previewColumns={previewColumns}
            onOpenAsPage={() => onOpenAsPage(row)}
            onOpenInPopup={() => onOpenInPopup(row)}
          />
        ))}
      </div>

      {/* Add card */}
      <div className="shrink-0 px-2 pb-2">
        <button
          onClick={onAddCard}
          className="flex items-center gap-1.5 w-full px-3 py-1.5 rounded-lg text-xs text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          New
        </button>
      </div>
    </div>
  )
}

// ──────────────────────────────────────────────────
// Card sub-component
// ──────────────────────────────────────────────────

interface CardProps {
  row: DatabaseRow
  previewColumns: DatabaseColumnSchema[]
  onOpenAsPage: () => void
  onOpenInPopup: () => void
}

function Card({ row, previewColumns, onOpenAsPage, onOpenInPopup }: CardProps): ReactElement {
  const handleDragStart = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('application/x-kanban-row-id', row.id)
    },
    [row.id]
  )

  // Build preview fields: show up to 2 non-empty fields.
  const previews: { name: string; display: string; isChip: boolean }[] = []
  for (const col of previewColumns) {
    if (previews.length >= 2) break
    const raw = row.yamlData[col.name]
    if (raw === undefined || raw === null || raw === '') continue

    if (col.type === 'select') {
      const text = coerceText(raw)
      if (text) previews.push({ name: col.name, display: text, isChip: true })
    } else if (col.type === 'multi-select') {
      const items = coerceList(raw)
      if (items.length > 0)
        previews.push({ name: col.name, display: items.join(', '), isChip: true })
    } else if (col.type === 'text') {
      const text = coerceText(raw)
      if (text) previews.push({ name: col.name, display: text, isChip: false })
    }
  }

  return (
    <div
      draggable
      onDragStart={handleDragStart}
      onClick={onOpenInPopup}
      className={cn(
        'group/card relative rounded-lg border border-[var(--glass-border)] bg-surface p-3 cursor-pointer',
        'hover:border-[var(--color-input-border-focus)] hover:shadow-sm transition-all',
        'active:scale-[0.98]'
      )}
    >
      {/* Hover action buttons */}
      <div className="absolute top-1.5 right-1.5 flex items-center gap-0.5 opacity-0 pointer-events-none group-hover/card:opacity-100 group-hover/card:pointer-events-auto transition-opacity">
        <div className="group/btn relative">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onOpenAsPage()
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
              onOpenInPopup()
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

      {/* Title */}
      <p className="text-sm font-medium text-neutral-ink truncate pr-12">{rowTitle(row.fileName)}</p>

      {/* Preview fields */}
      {previews.length > 0 && (
        <div className="mt-1.5 flex flex-col gap-1">
          {previews.map((p) => (
            <div key={p.name}>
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
