# Database Feature

> Notion-style database views over a folder of markdown files, backed by a per-workspace SQLite index

---

## System Overview

A "database" is a folder whose rows are markdown files with YAML frontmatter. The workspace's SQLite index (`.maek/database.db`) caches row metadata (yaml values, sort order, mtime) so views can render without re-scanning disk on every interaction.

```
Workspace folder (source of truth: markdown + yaml frontmatter)
        │
        │   databaseSync.ts — mtime-based reconciliation
        ▼
.maek/database.db  (SQLite: databases, rows, schema)
        │
        │   databaseHandlers.ts — IPC
        ▼
Renderer views: Table · Kanban · Calendar · Timeline
```

View type and view-specific config (e.g. kanban group column, lane colors) are persisted on the `DatabaseMeta` entry itself.

---

## Supported Views

| View | Component | Configuration |
|------|-----------|---------------|
| Table | `DatabaseTableView.tsx` | — |
| Kanban | `DatabaseKanbanView.tsx` | `KanbanViewConfig` (groupColumnId, laneColors) |
| Calendar | `DatabaseCalendarView.tsx` | `CalendarViewConfig` (dateColumnId) |
| Timeline | `DatabaseTimelineView.tsx` | `TimelineViewConfig` (dateColumnId, zoom) |

The active view is selected via `DatabaseViewContainer.tsx` based on `DatabaseMeta.viewType`. `ViewTypeConfig` in `src/shared/types.ts` is the discriminated union that couples `viewType` to its config shape.

---

## IPC Channels

All channels live under the `database:` namespace in `src/shared/constants.ts`.

| Channel | Direction | Purpose |
|---------|-----------|---------|
| `database:create` | R → M | Convert a folder into a database |
| `database:delete` | R → M | Remove the database entry (folder preserved) |
| `database:rename` | R → M | Rename the backing folder + DB entry |
| `database:getAll` | R → M | List databases in the current workspace |
| `database:updateSchema` | R → M | Replace column schema |
| `database:updateViewType` | R → M | Switch view type + persist view config |
| `database:getRows` | R → M | Return cached rows (reconciled with disk) |
| `database:addRow` | R → M | Create a new markdown file + row |
| `database:insertRow` | R → M | Create a row above/below a reference |
| `database:updateCell` | R → M | Update a single yaml field and reindex |
| `database:renameRow` | R → M | Rename the row's markdown file |
| `database:reorderRows` | R → M | Bulk reorder by id list |
| `database:applyKanbanDrop` | R → M | Atomic kanban drop: cell write + reorder + authoritative response |
| `database:deleteRow` | R → M | Delete the markdown file + row |
| `database:sync` | R → M | Force reconciliation of disk vs SQLite |
| `database:rowsChanged` | M → R | File-watcher notification (debounced) |

---

## Kanban Atomic Drop Flow

Kanban drag-and-drop uses `@hello-pangea/dnd`. A drop can change both the row's select value and the global row order, and both must land together — otherwise the file-watcher refetch would race and stomp optimistic state.

```
onDragStart ─► suspendWatcher()     (gate database:rowsChanged refetches)
onDragEnd   ─► applyKanbanDrop()    (pure reducer: snapshot → nextRows + IPC payload)
              │
              requestAnimationFrame (let @hello-pangea/dnd finish DOM cleanup)
              │
              applyAuthoritativeRows(nextRows)   (optimistic)
              │
              window.api.databaseApplyKanbanDrop(payload)
              │
              ├─► success: updateRowCell (if cross-lane) + reorderRows in SQLite,
              │            return { rows, database }; renderer reconciles.
              └─► failure: reload() + resumeWatcher()
```

The reducer (`applyKanbanDrop.ts`) is pure: given a snapshot `{ rows, groupColumn, laneOptions }` plus a `DropResult`, it returns either `null` (no-op) or `{ nextRows, payload }`. All drag state lives in `@hello-pangea/dnd`; React state changes only at drag end.

`useDatabaseView` exposes `applyAuthoritativeRows`, `suspendWatcher`, and `resumeWatcher` for this flow. Watcher suspension is scoped to the drop round-trip so unrelated external file edits are still picked up afterward.

---

## File Structure

```
src/main/maek/
├── databaseDb.ts          # SQLite connection + row/schema queries
├── databaseSync.ts        # Disk ↔ SQLite reconciliation (mtime-based)
├── databaseHandlers.ts    # IPC handlers (all database:* channels)
└── maekManager.ts         # .maek folder init + workspace config

src/renderer/features/database/
├── index.ts                       # Barrel export
├── DatabaseViewContainer.tsx      # Switches on viewType
├── DatabaseTableView.tsx          # Sticky header + sticky tfoot with new-row button
├── DatabaseKanbanView.tsx         # Kanban orchestrator (non-DnD concerns only)
├── DatabaseCalendarView.tsx
├── DatabaseTimelineView.tsx
├── hooks/
│   └── useDatabaseView.ts         # Rows + mutations + watcher suspend/resume
├── kanban/
│   ├── KanbanBoard.tsx            # Single DragDropContext, lane layout
│   ├── KanbanLane.tsx             # Droppable per lane + header + color menu
│   ├── KanbanCard.tsx             # Draggable card
│   ├── LaneColorMenu.tsx          # Per-lane color preset picker
│   ├── useKanbanBoard.ts          # Glue: DnD events ↔ IPC + optimistic state
│   ├── applyKanbanDrop.ts         # Pure reducer: snapshot + DropResult → next state
│   ├── constants.ts               # UNCATEGORIZED, DRAG_TYPE_CARD, LANE_COLOR_PRESETS
│   └── types.ts                   # KanbanSnapshot, KanbanLane, KanbanDropOutcome
├── components/                    # Shared cells, popovers, note popup, etc.
└── utils/                         # cellFormat, value coercion
```

### Key Dependencies

| Package | Purpose |
|---------|---------|
| `@hello-pangea/dnd` | Kanban drag-and-drop (maintained fork of react-beautiful-dnd) |

---

## Related Documents

- [ARCHITECTURE.md](../../ARCHITECTURE.md) — `.maek` folder conventions and workspace registry
- [docs/features/explorer.md](./explorer.md) — browse-as-folder mode for database folders
- [docs/features/editor.md](./editor.md) — frontmatter editing (affects database cells)
