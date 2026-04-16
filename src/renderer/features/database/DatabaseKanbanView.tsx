// DatabaseKanbanView — orchestrator for the kanban view.
//
// Owns only the concerns above the DnD layer:
//   - Resolve DatabaseMeta + the group (select) column used for lanes.
//   - Derive the laneOptions list and lane → rows mapping.
//   - Render KanbanBoard, feeding it drag handlers from useKanbanBoard.
//   - Handle non-DnD mutations: add card, add lane, change group column,
//     change lane color, open row in tab/popup.
//
// All drag state + commit flow lives in useKanbanBoard + applyKanbanDrop.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import { ChevronDown, ChevronRight, Columns3, Loader2 } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { FloatingMenu, type FloatingMenuPosition } from '@renderer/shared/components'
import type {
  DatabaseColumnSchema,
  DatabaseRow,
  KanbanViewConfig,
  ViewTypeConfig
} from '@shared/types'
import { useDatabaseView } from './hooks/useDatabaseView'
import { useWorkspaceStore } from '../explorer/stores/workspaceStore'
import { NotePopupModal } from './components/NotePopupModal'
import { SelectOptionsReorderList } from './components/SelectOptionsReorderList'
import { KanbanBoard } from './kanban/KanbanBoard'
import { useKanbanBoard } from './kanban/useKanbanBoard'
import { UNCATEGORIZED } from './kanban/constants'

interface DatabaseKanbanViewProps {
  databaseFolderPath: string
}

function resolveRowFilePath(rootPath: string, folderPath: string, fileName: string): string {
  const base = folderPath ? `${rootPath}/${folderPath}` : rootPath
  return `${base}/${fileName}`
}

export function DatabaseKanbanView({ databaseFolderPath }: DatabaseKanbanViewProps): ReactElement {
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const {
    meta,
    rows,
    isLoading,
    error,
    addRow,
    updateSchema,
    reload,
    applyAuthoritativeRows,
    suspendWatcher,
    resumeWatcher
  } = useDatabaseView(databaseFolderPath)

  const [popupFilePath, setPopupFilePath] = useState<string | null>(null)
  const [showGroupSelector, setShowGroupSelector] = useState(false)
  const [groupByMenuPos, setGroupByMenuPos] = useState<FloatingMenuPosition | null>(null)
  const groupByButtonRef = useRef<HTMLButtonElement>(null)

  // Group-by nested flyout state (Part B — reorder options for a hovered column).
  const [hoveredColId, setHoveredColId] = useState<string | null>(null)
  const [flyoutPos, setFlyoutPos] = useState<FloatingMenuPosition | null>(null)
  const flyoutInnerRef = useRef<HTMLDivElement>(null)
  const hoverOpenTimerRef = useRef<number | null>(null)
  const hoverCloseTimerRef = useRef<number | null>(null)

  // Clear pending timers on unmount.
  useEffect(() => {
    return () => {
      if (hoverOpenTimerRef.current !== null) window.clearTimeout(hoverOpenTimerRef.current)
      if (hoverCloseTimerRef.current !== null) window.clearTimeout(hoverCloseTimerRef.current)
    }
  }, [])

  const flyoutExtraDismissRefs = useMemo(() => [flyoutInnerRef], [])

  const columns = useMemo(() => {
    if (!meta) return []
    return [...meta.schema].sort((a, b) => a.order - b.order)
  }, [meta])

  const selectColumns = useMemo(() => columns.filter((c) => c.type === 'select'), [columns])

  const dbEntry = useWorkspaceStore((s) =>
    meta ? s.databases.find((d) => d.id === meta.id) : undefined
  )

  const kanbanConfig = useMemo<KanbanViewConfig | null>(() => {
    if (!dbEntry?.viewConfig) return null
    return dbEntry.viewConfig.type === 'kanban' ? dbEntry.viewConfig.config : null
  }, [dbEntry])

  const groupColumn = useMemo<DatabaseColumnSchema | null>(() => {
    if (!meta) return null
    const configGroupId = kanbanConfig?.groupColumnId ?? null
    if (configGroupId) {
      const col = meta.schema.find((c) => c.id === configGroupId)
      if (col) return col
    }
    return meta.schema.find((c) => c.type === 'select') ?? null
  }, [meta, kanbanConfig])

  const laneColors = useMemo(() => kanbanConfig?.laneColors ?? {}, [kanbanConfig])

  const laneOptions = useMemo<string[]>(() => (groupColumn?.options ?? []).slice(), [groupColumn])

  const previewColumns = useMemo(
    () =>
      groupColumn
        ? columns.filter((c) => c.id !== groupColumn.id).slice(0, 3)
        : columns.slice(0, 3),
    [columns, groupColumn]
  )

  // Partition rows into lanes (including UNCATEGORIZED) using the current
  // sortOrder for display order.
  const lanesByKey = useMemo<Map<string, DatabaseRow[]>>(() => {
    const map = new Map<string, DatabaseRow[]>()
    if (!groupColumn) return map
    for (const opt of laneOptions) map.set(opt, [])
    map.set(UNCATEGORIZED, [])
    const optionSet = new Set(laneOptions)
    const sorted = [...rows].sort((a, b) => a.sortOrder - b.sortOrder)
    for (const row of sorted) {
      const raw = row.yamlData[groupColumn.name]
      const value = typeof raw === 'string' ? raw.trim() : ''
      const key = value && optionSet.has(value) ? value : UNCATEGORIZED
      map.get(key)!.push(row)
    }
    return map
  }, [rows, groupColumn, laneOptions])

  const { onDragStart, onDragEnd } = useKanbanBoard({
    workspacePath: rootPath ?? '',
    databaseId: meta?.id ?? '',
    groupColumn: groupColumn ?? ({} as DatabaseColumnSchema),
    rows,
    laneOptions,
    applyAuthoritativeRows,
    suspendWatcher,
    resumeWatcher,
    reload
  })

  // --- Non-DnD mutations -------------------------------------------------

  const persistKanbanConfig = useCallback(
    async (patch: Partial<KanbanViewConfig>) => {
      if (!rootPath || !meta) return
      const liveDbEntry = useWorkspaceStore.getState().databases.find((d) => d.id === meta.id)
      const liveConfig: KanbanViewConfig =
        liveDbEntry?.viewConfig?.type === 'kanban'
          ? liveDbEntry.viewConfig.config
          : { groupColumnId: groupColumn?.id ?? null }
      const next: KanbanViewConfig = { ...liveConfig, ...patch }
      const viewConfig: ViewTypeConfig = { type: 'kanban', config: next }
      const result = await window.api.databaseUpdateViewType(
        rootPath,
        meta.id,
        'kanban',
        viewConfig
      )
      if (result.success) {
        useWorkspaceStore
          .getState()
          .setDatabases(
            useWorkspaceStore
              .getState()
              .databases.map((d) => (d.id === meta.id ? result.database : d))
          )
      }
    },
    [rootPath, meta, groupColumn]
  )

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

  const openRowInPopup = useCallback(
    (row: DatabaseRow) => {
      if (!rootPath || !meta) return
      setPopupFilePath(resolveRowFilePath(rootPath, meta.folderPath, row.fileName))
    },
    [rootPath, meta]
  )

  const handleAddCard = useCallback(
    (laneKey: string) => {
      if (!groupColumn) return
      const value = laneKey === UNCATEGORIZED ? '' : laneKey
      void addRow({ [groupColumn.name]: value })
    },
    [groupColumn, addRow]
  )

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

  const handleLaneColorChange = useCallback(
    (laneKey: string, colorKey: string) => {
      const next = { ...laneColors }
      if (colorKey === 'none') {
        delete next[laneKey]
      } else {
        next[laneKey] = colorKey
      }
      void persistKanbanConfig({ laneColors: next })
    },
    [laneColors, persistKanbanConfig]
  )

  const handleChangeGroupColumn = useCallback(
    async (columnId: string) => {
      setShowGroupSelector(false)
      setHoveredColId(null)
      await persistKanbanConfig({ groupColumnId: columnId })
    },
    [persistKanbanConfig]
  )

  const moveLane = useCallback(
    (laneKey: string, direction: 'left' | 'right') => {
      if (!groupColumn || !meta) return
      const opts = groupColumn.options ?? []
      const idx = opts.indexOf(laneKey)
      const swapIdx = direction === 'left' ? idx - 1 : idx + 1
      if (idx < 0 || swapIdx < 0 || swapIdx >= opts.length) return
      const next = [...opts]
      ;[next[idx], next[swapIdx]] = [next[swapIdx], next[idx]]
      const updatedCol: DatabaseColumnSchema = { ...groupColumn, options: next }
      void updateSchema(meta.schema.map((c) => (c.id === groupColumn.id ? updatedCol : c)))
    },
    [groupColumn, meta, updateSchema]
  )

  const reorderOptionsForColumn = useCallback(
    (colId: string, next: string[]) => {
      if (!meta) return
      const col = meta.schema.find((c) => c.id === colId)
      if (!col) return
      const updatedCol: DatabaseColumnSchema = { ...col, options: next }
      void updateSchema(meta.schema.map((c) => (c.id === colId ? updatedCol : c)))
    },
    [meta, updateSchema]
  )

  // Group-by menu open/close
  const openGroupByMenu = useCallback(() => {
    if (groupByButtonRef.current) {
      const rect = groupByButtonRef.current.getBoundingClientRect()
      setGroupByMenuPos({ x: rect.right, y: rect.bottom })
    }
    setShowGroupSelector(true)
  }, [])

  const closeGroupByMenu = useCallback(() => {
    setShowGroupSelector(false)
    setHoveredColId(null)
    if (hoverOpenTimerRef.current !== null) {
      window.clearTimeout(hoverOpenTimerRef.current)
      hoverOpenTimerRef.current = null
    }
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current)
      hoverCloseTimerRef.current = null
    }
  }, [])

  // Hover intent for the nested flyout — 120 ms open, 200 ms close, matching
  // the ColumnHeaderMenu submenu timing.
  const scheduleOpenFlyout = useCallback((colId: string, rowEl: HTMLElement) => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current)
      hoverCloseTimerRef.current = null
    }
    if (hoverOpenTimerRef.current !== null) {
      window.clearTimeout(hoverOpenTimerRef.current)
    }
    const rect = rowEl.getBoundingClientRect()
    hoverOpenTimerRef.current = window.setTimeout(() => {
      setFlyoutPos({ x: rect.right + 4, y: rect.top })
      setHoveredColId(colId)
      hoverOpenTimerRef.current = null
    }, 120)
  }, [])

  const scheduleCloseFlyout = useCallback(() => {
    if (hoverOpenTimerRef.current !== null) {
      window.clearTimeout(hoverOpenTimerRef.current)
      hoverOpenTimerRef.current = null
    }
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current)
    }
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setHoveredColId(null)
      hoverCloseTimerRef.current = null
    }, 200)
  }, [])

  const cancelCloseFlyout = useCallback(() => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current)
      hoverCloseTimerRef.current = null
    }
  }, [])

  const hoveredCol = useMemo(
    () => (hoveredColId ? (meta?.schema.find((c) => c.id === hoveredColId) ?? null) : null),
    [hoveredColId, meta]
  )

  // --- Fallback UIs ------------------------------------------------------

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

  if (!meta || !groupColumn || !rootPath) {
    return (
      <div className="flex h-full items-center justify-center text-muted-text">
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex items-center gap-3 px-4 py-1.5 text-xs text-muted-text shrink-0">
        <span>
          {rows.length} {rows.length === 1 ? 'card' : 'cards'}
        </span>
        {isLoading && <Loader2 className="w-3 h-3 animate-spin" />}

        {selectColumns.length > 1 && (
          <div className="ml-auto">
            <button
              ref={groupByButtonRef}
              onClick={() => (showGroupSelector ? closeGroupByMenu() : openGroupByMenu())}
              className="flex items-center gap-1 px-2 py-0.5 rounded-md hover:bg-surface-overlay transition-colors text-xs text-muted-text"
            >
              <span className="opacity-60">Group by:</span>
              <span className="text-neutral-ink font-medium">{groupColumn.name}</span>
              <ChevronDown className="w-3 h-3" />
            </button>
            <FloatingMenu
              isOpen={showGroupSelector}
              position={groupByMenuPos}
              onClose={closeGroupByMenu}
              anchorRef={groupByButtonRef}
              extraDismissRefs={flyoutExtraDismissRefs}
              minWidth={180}
            >
              {selectColumns.map((col) => (
                <div
                  key={col.id}
                  onMouseEnter={(e) => scheduleOpenFlyout(col.id, e.currentTarget)}
                  onMouseLeave={scheduleCloseFlyout}
                >
                  <button
                    onClick={() => void handleChangeGroupColumn(col.id)}
                    className={cn(
                      'w-full flex items-center gap-2 text-left px-3 py-1.5 text-xs transition-colors',
                      col.id === groupColumn.id
                        ? 'text-neutral-ink font-medium bg-surface-overlay'
                        : 'text-muted-text hover:text-neutral-ink hover:bg-surface-overlay'
                    )}
                  >
                    <span className="flex-1 truncate">{col.name}</span>
                    <ChevronRight className="w-3 h-3 opacity-60" />
                  </button>
                </div>
              ))}
            </FloatingMenu>

            {hoveredCol && (
              <FloatingMenu
                isOpen={showGroupSelector}
                position={flyoutPos}
                onClose={() => setHoveredColId(null)}
                minWidth={220}
              >
                <div
                  ref={flyoutInnerRef}
                  onMouseEnter={cancelCloseFlyout}
                  onMouseLeave={scheduleCloseFlyout}
                  className="px-2 pt-2 pb-2"
                >
                  <div className="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-text">
                    Reorder options
                  </div>
                  <div className="max-h-[60vh] overflow-y-auto">
                    <SelectOptionsReorderList
                      options={hoveredCol.options ?? []}
                      onReorder={(next) => reorderOptionsForColumn(hoveredCol.id, next)}
                      droppableId={`groupby-options-${hoveredCol.id}`}
                    />
                  </div>
                </div>
              </FloatingMenu>
            )}
          </div>
        )}
      </div>

      <KanbanBoard
        laneOptions={laneOptions}
        lanesByKey={lanesByKey}
        previewColumns={previewColumns}
        laneColors={laneColors}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onAddCard={handleAddCard}
        onAddLane={() => void handleAddLane()}
        onOpenAsPage={openRowAsPage}
        onOpenInPopup={openRowInPopup}
        onLaneColorChange={handleLaneColorChange}
        onMoveLane={moveLane}
      />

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
