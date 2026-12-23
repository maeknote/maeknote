# Database Feature

> Notion-style database views over a folder of markdown files, backed by a per-workspace SQLite index

---

## System Overview

A "database" is a folder whose rows are markdown files with YAML frontmatter. The workspace's SQLite index (`.maek/database.sqlite`) caches row metadata (yaml values, sort order, mtime and content hash) so views can render without re-scanning disk on every interaction.

```
Workspace folder (source of truth: markdown + yaml frontmatter)
        │
        │   databaseSync.ts — fingerprint/hash reconciliation
        ▼
.maek/database.sqlite  (SQLite: databases, rows, schema)
        │
        │   databaseHandlers.ts — IPC
        ▼
Renderer views: Table · Kanban · Calendar · Timeline
```

Each database owns one shared schema and row set, plus a list of named display views. View config (for example kanban group column, lane colors, table column order, sort, and filter) is persisted per `DatabaseViewDefinition`; views never duplicate column definitions or row values.

---

## Supported Views

| View     | Component                  | Configuration                                  |
| -------- | -------------------------- | ---------------------------------------------- |
| Table    | `DatabaseTableView.tsx`    | —                                              |
| Kanban   | `DatabaseKanbanView.tsx`   | `KanbanViewConfig` (groupColumnId, laneColors) |
| Calendar | `DatabaseCalendarView.tsx` | `CalendarViewConfig` (dateColumnId)            |
| Timeline | `DatabaseTimelineView.tsx` | `TimelineViewConfig` (dateColumnId, zoom)      |

New databases are seeded with four default views: `Table`, `Kanban`, `Timeline`, and `Calendar`. Users can add multiple views of any supported type, rename them, delete them, and switch the active view through `DatabaseViewContainer.tsx` based on `DatabaseMeta.activeViewId`. `DatabaseMeta.viewType` and `DatabaseMeta.viewConfig` remain compatibility projections of the active named view.

Calendar and Timeline both accept `date` or `date-range` columns:

- **Calendar** renders multi-day `date-range` events as horizontal bars that span their full range across day cells (Google Calendar style). Bars are absolute-positioned in a per-week overlay so they cross cell boundaries; `layoutCalendarWeeks` greedily assigns lanes so overlapping events stack vertically.
- **Timeline** renders a Gantt-style horizontal axis with zoom levels (`day` / `week` / `month`), a sticky header, and a "today" indicator line. Unscheduled rows live in a collapsible footer strip.

---

## All notes (workspace database)

One per workspace. **All notes** sits with the workspace tools in the sidebar (under Search), not in Files, because it is not a file. It opens a **single table** (no view switcher) over **every note in the workspace**, with or without frontmatter.

- Stored like any database: a manifest at the workspace root (`<root>/.maek-database.json`, folder path `''`), created on the first open (`src/main/maek/workspaceDatabase.ts`, IPC `database:ensureWorkspace`).
- **Every frontmatter key in use is a column.** Each time the table mounts it adds columns for keys that appeared since, after the existing ones (most used first). Types are guessed (boolean, number, date, date-range, list, select for a few repeated values); a key whose notes disagree on the shape becomes text, and text cells show lists comma-joined and ranges as `start → end`.
- **Notes without any property sort last**, whatever the sort (`propertiesFirst` in `rowSort.ts`); a filter can still narrow them.
- **Rendering**: rows mount 200 at a time as the table scrolls, and each row is one line (long values end in an ellipsis; the cell editor shows the full value). Filter and Sort menus show a column search and the first 8 columns with "Show N more" once a table has more than 8 columns (`ColumnPickerList.tsx`).
- Rows are keyed by workspace-relative path (`projects/Plan.md`); the title shows the file name and the table shows the folder next to it. Renaming a row keeps it in its folder; new rows are created at the root.
- Scanned like `page.query()` (`src/main/fs/markdownWalk.ts`): hidden folders, `.maek`, heavy folders, explorer exclusions and symlinks are skipped; All notes has no note or entry cap. Only HTML page queries retain bounded scans.
- Watcher events update both the folder database that holds a note and All notes (`handleDatabaseFileEvent` returns every touched id).
- It never widens the watch scope, cannot be renamed (that would rename the workspace), and deleting it never trashes the root folder.
- Measured on a 114k-file workspace (2,173 notes, 52 columns): first open 0.4 s to index, re-open 0.06 s, table on screen in 0.8 s with 29k DOM nodes. Rendering every row at once took 3.7 s and 300k DOM nodes, which is why rows are paged.
- Tests: `node --test tests/unit/workspace-database.test.mjs`.

## IPC Channels

All channels live under the `database:` namespace in `src/shared/constants.ts`.

| Channel                    | Direction | Purpose                                                           |
| -------------------------- | --------- | ----------------------------------------------------------------- |
| `database:create`          | R → M     | Convert a folder into a database                                  |
| `database:delete`          | R → M     | Remove the database entry (folder preserved)                      |
| `database:rename`          | R → M     | Rename the backing folder + DB entry                              |
| `database:getAll`          | R → M     | List databases in the current workspace                           |
| `database:updateSchema`    | R → M     | Replace column schema                                             |
| `database:updateViewType`  | R → M     | Legacy compatibility shim for switching by type                   |
| `database:setActiveView`   | R → M     | Switch the active named view                                      |
| `database:createView`      | R → M     | Add a named view and make it active                               |
| `database:updateView`      | R → M     | Rename a view or persist its display config                       |
| `database:deleteView`      | R → M     | Delete a view without touching rows, columns, or files            |
| `database:getRows`         | R → M     | Return cached rows (reconciled with disk)                         |
| `database:addRow`          | R → M     | Create a new markdown file + row                                  |
| `database:insertRow`       | R → M     | Create a row above/below a reference                              |
| `database:updateCell`      | R → M     | Update a single yaml field and reindex                            |
| `database:renameRow`       | R → M     | Rename the row's markdown file                                    |
| `database:reorderRows`     | R → M     | Bulk reorder by id list                                           |
| `database:applyKanbanDrop` | R → M     | Atomic kanban drop: cell write + reorder + authoritative response |
| `database:deleteRow`       | R → M     | Delete the markdown file + row                                    |
| `database:sync`            | R → M     | Force reconciliation of disk vs SQLite                            |
| `database:rowsChanged`     | M → R     | File-watcher notification (debounced)                             |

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
              ├─► success: updateRowCell or removeRowCell (if cross-lane) +
              │            reorderRows in SQLite, return { rows, database };
              │            renderer reconciles.
              └─► failure: reload() + resumeWatcher()
```

The reducer (`applyKanbanDrop.ts`) is pure: given a snapshot `{ rows, groupColumn, laneOptions }` plus a `DropResult`, it returns either `null` (no-op) or `{ nextRows, payload }`. All drag state lives in `@hello-pangea/dnd`; React state changes only at drag end.

**No Value lane semantics.** Dropping onto the No Value (UNCATEGORIZED) lane sends `rowMove.newValue = null`, which routes to `removeRowCell` and deletes the yaml field from the row's frontmatter entirely (rather than writing an empty string). The optimistic local mutation in `applyKanbanDrop.ts` mirrors this by deleting the key from `yamlData`.

**Card drag handle.** `KanbanCard` exposes `dragHandleProps` only on a top-center grip icon (visible on hover), not on the entire card body. Inline title and property editors inside the card would otherwise swallow drag attempts; a dedicated handle gives the user an unambiguous grab target.

`useDatabaseView` exposes `applyAuthoritativeRows`, `suspendWatcher`, and `resumeWatcher` for this flow. Watcher suspension is scoped to the drop round-trip so unrelated external file edits are still picked up afterward.

---

## Calendar & Timeline Drag

Calendar and Timeline implement drag-to-reschedule on top of the existing `updateCell` IPC. Drag math is isolated in pure helpers under `utils/` so the view components only handle pointer/DOM concerns:

| Helper                                               | View     | Modes                                  | Returns                                                                                                                         |
| ---------------------------------------------------- | -------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `utils/calendarDrag.ts` (`computeCalendarDropValue`) | Calendar | drop-on-day                            | Next YAML value (`string` for `date`, `{ start, end }` for `date-range` preserving original duration), or `null` when unchanged |
| `utils/calendarLayout.ts` (`layoutCalendarWeeks`)    | Calendar | —                                      | Per-week segments with lane indices for the absolute-positioned bar overlay                                                     |
| `utils/timelineDrag.ts` (`computeTimelineDragValue`) | Timeline | `move` / `resize-start` / `resize-end` | Next YAML value (`string` or `{ start, end }`), or `null`. Enforces min 1-day duration by clamping resize handles               |

Interaction patterns:

- **Calendar** uses HTML5 drag-and-drop (`draggable` + `onDragStart/Over/Drop`). A hidden `application/x-maek-row-id` MIME carries the row id; the source bar stays `pointer-events:auto` during the drag while other bars flip to `pointer-events:none` so day cells underneath receive `dragover`.
- **Timeline** uses Pointer Events with `setPointerCapture`. Drags below a 3px threshold are treated as clicks (opens the note popup). The hook debounces preview updates via `deltaDays = Math.round(deltaPx / dayWidth)`, escape cancels, and a `justDraggedRef` flag suppresses the synthetic click that follows `pointerup`.

Both flows call `suspendWatcher()` at drag start and `resumeWatcher()` at drop/cancel, so the file-watcher can't stomp optimistic state mid-drag.

---

## Note Popup

All four views render rows via `components/NotePopupModal.tsx`, which injects a temporary editor tab into `tabStore` and reuses the standard `TitleBar` / `Breadcrumb` / `FrontmatterPanel` / `EditorPane` chrome inside a portal. Each view supplies an `onRename` callback that calls `database:renameRow` and updates its own `popupFilePath` to the renamed path so the modal re-mounts against the new file. Edits are autosaved through a popup-local debounce (the global `useAutoSave` hook only watches the active tab) and the cleanup effect flushes any unsaved edits before discarding the temp tab.

## Cell Editing

Table cells and kanban card fields share option-list UI from `components/cellEditors.tsx` so select and multi-select behavior stays aligned across views. Select editors can add a new option inline and immediately pick it; multi-select editors can add a new option and include it in the current draft selection before the user clicks Done.

Text cells use auto-growing textareas, preserve line breaks in read mode, and commit with Cmd/Ctrl+Enter or the Done action. Number, date, date-range, list, and boolean fields use compact type-specific editors; boolean table cells render as direct checkboxes.

---

## File Structure

```
src/main/maek/
├── databaseDb.ts          # SQLite connection + row/schema queries
├── databaseSync.ts        # Disk ↔ SQLite reconciliation (fingerprint/hash) + updateRowCell / removeRowCell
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
│   ├── KanbanCard.tsx             # Draggable card with top-center grip handle (drag source isolated from inline editors)
│   ├── LaneColorMenu.tsx          # Per-lane color preset picker
│   ├── useKanbanBoard.ts          # Glue: DnD events ↔ IPC + optimistic state
│   ├── applyKanbanDrop.ts         # Pure reducer: snapshot + DropResult → next state
│   ├── constants.ts               # UNCATEGORIZED, DRAG_TYPE_CARD, LANE_COLOR_PRESETS
│   └── types.ts                   # KanbanSnapshot, KanbanLane, KanbanDropOutcome
├── components/                    # Shared cells, popovers, note popup, etc.
│   ├── Cell.tsx                   # Table cell display/edit switch by column type
│   └── cellEditors.tsx            # Shared select/multi-select option list popovers
└── utils/
    ├── cellFormat.ts              # Value coercion + date-range parsing
    ├── calendarDrag.ts            # Pure: day-drop → next YAML value (date / date-range)
    ├── calendarLayout.ts          # Pure: events → per-week segments with lanes
    └── timelineDrag.ts            # Pure: move/resize + snapped delta → next YAML value
```

### Key Dependencies

| Package             | Purpose                                                       |
| ------------------- | ------------------------------------------------------------- |
| `@hello-pangea/dnd` | Kanban drag-and-drop (maintained fork of react-beautiful-dnd) |

---

## Related Documents

- [ARCHITECTURE.md](../../ARCHITECTURE.md) — `.maek` folder conventions and workspace registry
- [docs/features/explorer.md](./explorer.md) — browse-as-folder mode for database folders
- [docs/features/editor.md](./editor.md) — frontmatter editing (affects database cells)

## Snapshot, conflict and recovery contracts

Rows are shared by workspace/database key across view mounts. View changes render the last intent immediately while saves are serialized; failed view saves restore the persisted view. Watcher notifications invalidate only the matching database, including while no view is mounted. Drag suspends snapshot refreshes and replays invalidation afterward. Initial loading and refresh failures are distinct: a successful snapshot, including an empty one, stays visible with an error/retry message.

`fileSnapshots.ts` caches stable `(mtimeNs, ctimeNs, size, ino, dev)` fingerprints and parsed YAML/content hashes. Sync has at most eight concurrent readers and commits in transactions of 500 notes, yielding between chunks. Completed chunks survive a failed sync. Concurrent syncs for the same database share a promise. Workspace scans preserve the last row for unreadable/changing files and retry them on a later refresh. Folder database read failures abort the refresh. `database_rows.file_hash TEXT NOT NULL DEFAULT ''` is an additive migration; initial sync fills it without replacing row IDs or manual order. A content hash is also returned as `DatabaseRow.fileHash`.

Row edits/deletes/renames and kanban moves carry observed hashes; schema/cell commands also carry observed metadata versions. Commands reject changed file bytes or schema versions, and metadata versions advance monotonically. The main IPC and watcher bridge share one workspace queue. Editors await boolean save results: failed cell/card/option saves retain drafts, and a new option is persisted before its row value.

Row and manifest writes use temporary siblings. Existing row writes retain YAML comments, untouched properties, BOM/CRLF and the exact body suffix; malformed frontmatter is refused. New row creation is exclusive. A failed manifest write restores SQLite metadata. File/index partial failures are logged and reconciled from markdown on refresh; they are not represented as a transaction across filesystem, manifest and SQLite.

Timeline dates use local ISO calendar-day parsing, include today and 365-day margins, center once after initial hydration, and preserve pan when data changes. Wheel translation respects native horizontal gestures, vertical overflow, delta modes, Shift and scroll boundaries. Drag previews expose dates; the background grid fills the viewport, and unscheduled drops show the candidate date.

See [CSV spreadsheet editor](./spreadsheet.md) for regression commands and the independent structured-data implementation record.


### Large All notes indexes

All notes opens its tab immediately. After 300 ms, long scans show Finding notes
and Indexing notes counts, with an accessible progress bar during indexing.
Failures show the reason and Try again. Closing the tab leaves indexing running.
Existing SQLite rows appear before reconciliation and remain read-only while updating.

An additive `file_size INTEGER NOT NULL DEFAULT -1` migration lets sync compare
persisted size and mtime before reading contents, including after restart. App
edits still read and hash bytes for conflict checks. The first sync populates old
rows' missing sizes. Progress arrives on `database:syncProgress`, throttled to
100 ms after the first 300 ms, for windows showing the workspace.

Run `npm run perf:all-notes -- --json /tmp/all-notes.json` for seeded synthetic
workspaces (2k/20k/50k/100k), warm filesystem cache. The default is 2k notes once; explicit `--full` selects the complete matrix. `--baseline`
bundles the pinned pre-change sync with the walk cap removed; `--sizes 2000 --runs 1` selects
a shorter run. The harness asserts complete row counts, first-index reads, and
zero content reads after a fresh-process restart.


2026-11-16 diagnostic observations (warm cache): at 2k notes the first sync was
442 ms median and restart sync 314 ms; at 50k they were 12.95 s and 9.04 s.
Restart runs read zero file contents. The one completed 100k run returned all rows
with a 44.09 MB JSON payload. Larger cases overlapped fixture I/O, so these are
not isolated performance comparisons. The user accepted the completed tests and
stopped additional large local runs. See the execution plan for the full record
and unmeasured renderer/paging gates.

## Shared control styling

The four views share 28px toolbar controls and compact Save/Cancel actions. Save commits a draft; filter Done closes a live editor. Failed saves keep drafts open and pending fields stay disabled. Title actions reveal on focus as well as hover. Popover inputs share semantic input tokens and one glass surface. Kanban retains lane colors and 8px cards without hover shadows; calendar day headers reserve 36px for add actions; timeline titles remain readable beyond short bars. Narrow calendar, kanban and timeline toolbars scroll horizontally. `npm run test:ui -- design-controls` checks real renderer focus, rejected drafts, calendar drops, timeline move/resize, and busy confirmation behavior against an isolated in-memory IPC boundary.
