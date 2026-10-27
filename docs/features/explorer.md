# Explorer Feature

> Detailed implementation documentation for the file tree sidebar

---

## System Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│                              Renderer Process                             │
│  ┌─────────────────────────────────────────────────────────────────┐    │
│  │  Explorer.tsx (Orchestrator)                                     │    │
│  │  ┌─────────────────┐  ┌──────────────────────────────────────┐  │    │
│  │  │ FolderSelector  │  │ TreeContainer                        │  │    │
│  │  │                 │  │  ┌─────────────┐ ┌────────────────┐  │  │    │
│  │  │ [Open Folder]   │  │  │FolderHighlight│ FileTree       │  │    │
│  │  └────────┬────────┘  │  │ (overlay)    │ │  └─FileNode    │  │    │
│  │           │           │  └─────────────┘ │  (context menu) │  │    │
│  │           │           │                  │  (inline edit)  │  │    │
│  │           │           │  ExplorerContextMenu (Portal)       │    │
│  └───────────┼───────────┴──────────────────────────────────────┘  │    │
│              │                                                       │    │
│  ┌───────────▼───────────┐     ┌─────────────────────────────────┐  │    │
│  │         Hooks         │     │         Stores (Zustand)         │  │    │
│  │  ┌─────────────────┐  │     │  ┌─────────────┐ ┌───────────┐  │  │    │
│  │  │useOpenDirectory │  │<--->│  │workspaceStore│ │dragStore │  │    │
│  │  │useFileWatcher   │  │     │  │ - rootPath   │ │-isDragging│  │    │
│  │  │useMoveFile      │  │     │  │ - files      │ │-dropTarget│  │    │
│  │  │useFileOperations│  │     │  └─────────────┘ └───────────┘  │    │
│  │  │useExplorerShort │  │     │  ┌─────────────┐ ┌───────────┐  │    │
│  │  │  cuts           │  │     │  │contextMenu │ │clipboard │  │    │
│  │  └─────────────────┘  │     │  │  Store      │ │  Store   │  │    │
│  └───────────┬───────────┘     │  └─────────────┘ └───────────┘  │    │
│              │                  └─────────────────────────────────┘    │
└──────────────┼───────────────────────────────────────────────────────┘    │
               │ IPC (window.api)                                           │
┌──────────────▼───────────────────────────────────────────────────────────┐
│                              Main Process                                  │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────────────┐   │
│  │  IPC Handlers   │  │ watchService/   │  │  moveValidation.ts      │   │
│  │  (index.ts)     │  │  (chokidar)     │  │  (fs.rename)            │   │
│  └────────┬────────┘  └────────┬────────┘  └─────────────────────────┘   │
│           │                    │                                          │
│           │           ┌────────▼────────┐                                 │
│           │           │ utilityProcess  │  <- src/main/workers/          │
│           │           │ watcher worker  │     fileWatcherWorker.ts       │
│           │           │  (debounce)     │                                 │
│           │           └────────┬────────┘                                 │
│           │           ┌────────▼────────┐                                 │
│           │           │   eventDam.ts   │  <- Batching & deduplication   │
│           │           └─────────────────┘                                 │
│           │                                                               │
│  ┌────────▼────────────────────────────────────────────────────────────┐ │
│  │                        File System (Node.js fs)                      │ │
│  └──────────────────────────────────────────────────────────────────────┘ │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## Sidebar Layout

The explorer fills the left side panel on the flat `warm-vellum` surface. From
top to bottom:

| Row | Content |
|-----|---------|
| Traffic light row | 40px drag region; `sidebar-toggle-button` closes the sidebar |
| Folder selector | `FolderSelector`, full width |
| Search | Opens the same file picker as ⌘P |
| Add new | `ExplorerCreateButton`: a click opens New Note, New Database ▸ (Table, Kanban Board, Timeline, Calendar), New Folder (the database submenu opens on hover). ⌘N still creates a note directly |
| Favorites | Sticky header + `FavoritesList` rows; hidden while there are no favorites |
| Files header | Section label with a Refresh `icon-button` (spins while rescanning, then shows a toast) |
| Tree | `TreeContainer` + `FileTree` |
| Footer | Settings `icon-button`; no divider above it |

Search, Add new, and the Files header are hidden until a workspace is open.

### Favorites and the Shared Scroller

- Any tree item can be a favorite: notes and other files, folders, databases.
  Toggle it from the tree context menu (Add to / Remove from Favorites).
  Clicking a favorite file or database opens it (double-click pins); clicking a
  folder reveals it in Files. The row context menu has Show in Files and
  Remove from Favorites.
- Drag a favorite to reorder it (5px threshold like the tree; the dragged row
  dims and a red line marks the drop slot; Escape cancels). The release does
  not also open the row.
- Drop tree items onto Favorites to add them at the marked slot (multi-select
  drags add all; existing favorites move). Nothing moves on disk. While a tree
  drag is active and there are no favorites, the section shows a
  "Drop here to add to Favorites" zone. The tree drag is react-dnd HTML5: its
  window dragover handler refuses drops outside the tree, so `FavoritesList`
  adds a window listener at drag start (after react-dnd's) that re-allows the
  drop only for events inside the Favorites zone. `dragStore` carries the
  dragged ids (`dragIds`) and `isOverFavorites` (suppresses the Files root-drop
  highlight).
- Hovering a favorite shows an × button that removes it.
- Stored per workspace in `.maek/favorites.json` (`{ version: 1, items }`,
  workspace-relative paths in display order) via `explorer:favorites:*`.
  In-app rename, move and delete update the entries; items missing from the
  tree are kept on disk but not shown. Other windows sync over a
  BroadcastChannel.
- Favorites and Files share one scroller (`.explorer-content-scroll`). Both
  section headers are its direct children and `sticky`, stacked at top 0 and
  32px, so only the labels stay pinned while the content scrolls.
- The tree stays virtualized: `FileTree` renders it in a sticky window under
  the headers, inside a section as tall as the full tree.
  `useUnifiedSidebarScroll` maps the shared scrollTop to the tree's own offset,
  mirrors keyboard/`scrollTo` scrolls back, forwards wheel input over the tree,
  and keeps visible tree rows still when favorites change. The math lives in
  `utils/unifiedScroll.ts` (`npm run test:unified-scroll`).

### Names in the Tree

- Files use `FileNameLabel`: every file, including `.md`, shows its extension
  as muted text. There are no file type icons.
- Database folders show their name followed by a muted `Database` label.
- Custom folder icons stay. `.maek`, `.codex` and `.claude` are plain hidden
  folders; `.maek` still refuses move, rename, delete and drops.
- Depth guides stop at 10 levels so deep paths keep their names visible.
- The selected row uses `bg-maek-red/10 text-maek-red`.

---

## Data Flow Diagrams

### 1. Workspace Startup and Loading Flow

Flow when the app starts, restores a previous workspace, or opens a launch target in a new window

```
┌──────────┐     ┌──────────────────────┐     ┌──────────────┐     ┌──────────────┐
│   User   │     │ WorkspaceStartupGate │     │  Explorer.tsx │     │ Main Process │
└────┬─────┘     └──────────┬───────────┘     └──────┬───────┘     └──────┬───────┘
     │                      │                          │                    │
     │  App start           │                          │                    │
     │ ────────────────────>│                          │                    │
     │                      │ getWindowLaunchContext()                      │
     │                      │──────────────────────────────────────────────>│
     │                      │                          │                    │
     │                      │ <── workspace/file/folder launch target ─────│
     │                      │                          │                    │
     │                      │ openWorkspacePath() when launch context exists│
     │                      │──────────────────────────────────────────────>│
     │                      │                          │                    │
     │                      │ <── scan result ─────────────────────────────│
     │                      │                          │                    │
     │                      │ apply launch target:                         │
     │                      │ - workspace -> clear selection               │
     │                      │ - folder -> focus that folder                │
     │                      │ - file -> focus parent folder + open tab     │
     │                      │                          │                    │
     │                      │ getWorkspaceBootstrapState() if no context   │
     │                      │──────────────────────────────────────────────>│
     │                      │                          │                    │
     │                      │ <── requiresSetup / restore target ──────────│
     │                      │                          │                    │
     │                      │ show FirstWorkspaceSetupModal                │
     │                      │ or restore getLastWorkspace()                │
     │                      │──────────────────────────────────────────────>│
     │                      │                          │                    │
     │                      │ <── openWorkspacePath / createInitial result │
     │                      │                          │                    │
     │                      │ setWorkspace()           │                    │
     │                      │─────────────────────────>│                    │
     │                      │                          │ start watcher      │
     │                      │                          │ via useFileWatcher │
     │  <────────────── UI Update: modal or file tree ready ───────────────│
```

### Opening a Workspace (stages, cancel, retry)

Every open path (startup restore, launch context, Open Folder..., workspace
list) goes through `utils/openWorkspace.ts`. `stores/workspaceOpenStore.ts`
tracks the run with an epoch:

| Stage | Work | Cancel |
|-------|------|--------|
| `choosing` | Native folder picker (`pickDirectory`) | Picker cancel |
| `scanning` | `openWorkspacePath` reads the tree in main | Yes: result is dropped, current workspace stays |
| `preparing` | `.maek` init, register, save and close previous tabs, recent files | No |
| `restoring` | `useTabPersistence` reopens saved tabs, then calls `markRestored` | No (20s cap) |

`components/WorkspaceOpenProgress.tsx` shows the stages after 300ms (fast opens
never show it) with Cancel, and Retry/Dismiss after a failure. A newer open
supersedes an older one; the stale scan result is ignored. The workspace
selector stays usable while a folder is being read. A folder that no longer
exists is removed from the list with the existing toast.

### Hidden Files

`stores/explorerSettingsStore.ts` mirrors `.maek/explorer-settings.json` per
workspace: `showHiddenFiles` (default `false`) and `shownHiddenPaths`
(workspace-relative paths). Both are edited in Settings > Workspace > Hidden
Files, which lists the workspace's dot entries (`window.api.listHiddenEntries`)
with a switch each, plus a "Show all hidden files" switch.

`src/shared/hiddenPaths.ts` holds the one rule the scanner, the watcher worker
and `deriveVisibleFiles` / `deriveSearchableFiles` share: a path is hidden when
one of its dot segments is not in `shownHiddenPaths`. Inside a shown folder,
nested dot entries are hidden again until shown themselves. `.maek`, `.claude`
and `.codex` follow the same rule, and `.maek` is never searchable. The fixed
scan/watch exclusions (`.git`, `node_modules`, `.cache`, ...) never show and are
never listed. Other windows on the same workspace follow through a
`BroadcastChannel`; a change re-watches and rescans the workspace.

### 2. File Watching Flow

Flow when external file changes are detected and UI updates

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│  File System │     │ Watch Worker │     │ Main Process │     │  eventDam    │     │   Renderer   │
└──────┬───────┘     └──────┬───────┘     └──────┬───────┘     └──────┬───────┘     └──────┬───────┘
       │                    │                    │                    │
       │  File changed      │                    │                    │
       │ ──────────────────>│                    │                    │
       │                    │                    │                    │
       │                    │ chokidar event     │                    │
       │                    │───────────────────>│ raw-event          │
       │                    │                    │───────────────────>│
       │                    │                    │                    │
       │                    │                    │ ┌────────────────┐ │
       │                    │                    │ │ Accumulate     │ │
       │                    │                    │ │ 100ms debounce │ │
       │                    │                    │ └────────────────┘ │
       │                    │                    │                    │
       │                    │                    │ ┌────────────────┐ │
       │                    │                    │ │ Deduplicate:   │ │
       │                    │                    │ │ add+delete=nop │ │
       │                    │                    │ │ Sort: del first│ │
       │                    │                    │ └────────────────┘ │
       │                    │                    │                    │
       │                    │                    │  IPC: fs:changes   │
       │                    │                    │ ──────────────────>│
       │                    │                    │                    │
       │                    │                    │    ┌───────────────┴───────┐
       │                    │                    │    │ useFileWatcher        │
       │                    │                    │    │   |                   │
       │                    │                    │    │ applyFileChanges()    │
       │                    │                    │    │   |                   │
       │                    │                    │    │ surgicalUpdate()      │
       │                    │                    │    │   - O(1) index lookup │
       │                    │                    │    │   - Minimal mutations │
       │                    │                    │    │   |                   │
       │                    │                    │    │ FileTree re-render    │
       │                    │                    │    └───────────────────────┘
```

`watchPolicy.ts` selects the watch mode from the last workspace scan metrics. Workspaces above
the file, directory, or watched-entry thresholds use reduced mode: the root is watched shallowly,
database folders and expanded folders are watched one level deep, and open files are watched
directly. `useFileWatcher` updates this scope from the current tabs, registered databases, and
react-arborist folder toggles.

If an add event references a parent missing from the flat tree, `workspaceStore.applyFileChanges`
schedules a debounced `fs:rescan:directory` call for that parent and feeds the returned
`FileChangeList` through the same surgical update path. The Explorer refresh button calls
`fs:rescan:workspace`, replacing the raw file list with a fresh async scan.

### 3. Drag and Drop Flow

Flow when user drags and drops files/folders within the tree (internal) or from Finder (external)

```
┌──────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│   User   │     │  FileNode    │     │    Stores    │     │ Main Process │
└────┬─────┘     └──────┬───────┘     └──────┬───────┘     └──────┬───────┘
     │                  │                    │                    │
     │  Start drag      │                    │                    │
     │ ────────────────>│                    │                    │
     │                  │                    │                    │
     │                  │ setDragging(true)  │                    │
     │                  │ ──────────────────>│ dragStore          │
     │                  │                    │                    │
     │  Drag over       │                    │                    │
     │  folder          │                    │                    │
     │ ────────────────>│                    │                    │
     │                  │                    │                    │
     │                  │ setDropTarget()    │                    │
     │                  │ ──────────────────>│ dragStore          │
     │                  │                    │    │               │
     │                  │                    │    ▼               │
     │                  │                    │ FolderHighlight    │
     │                  │                    │ overlay render     │
     │                  │                    │                    │
     │  Drop            │                    │                    │
     │ ────────────────>│                    │                    │
     │                  │                    │                    │
     │                  │  FileTree.onMove() │                    │
     │                  │ ──────────────────>│                    │
     │                  │                    │                    │
     │                  │                    │ useMoveFile()      │
     │                  │                    │ ──────────────────>│
     │                  │                    │                    │
     │                  │                    │    ┌───────────────┴───────┐
     │                  │                    │    │ 1. validateMove()     │
     │                  │                    │    │ 2. fs.rename()        │
     │                  │                    │    │ 3. Watcher detects    │
     │                  │                    │    └───────────────┬───────┘
     │                  │                    │                    │
     │                  │                    │ rebasePaths()      │
     │                  │                    │ (tabStore sync)    │
     │                  │                    │                    │
     │                  │                    │ <─── fs:changes    │
     │                  │                    │      (auto update) │
     │                  │                    │                    │
     │                  │ setDragging(false) │                    │
     │                  │ ──────────────────>│ dragStore          │
     │                  │                    │                    │
     │  <─── UI Update  │                    │                    │
```

**External drop (Finder → tree):** `useExternalDrop` detects native file drags via
`dataTransfer.types.includes('Files')`, sets `isExternalDrag` in `dragStore` for
`FolderHighlight` feedback, computes the target folder from cursor position over the
virtual tree, and imports each file via `fs:file:import` (preserving original names with
conflict resolution).

### 4. Context Menu Flow

Flow when user right-clicks on a file, folder, or empty space

```
┌──────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│   User   │     │FileNode/Root │     │contextMenuSt │     │  FileTree    │
└────┬─────┘     └──────┬───────┘     └──────┬───────┘     └──────┬───────┘
     │                  │                    │                    │
     │  Right-click     │                    │                    │
     │ ────────────────>│                    │                    │
     │                  │                    │                    │
     │                  │ openMenu(pos,      │                    │
     │                  │   node|null)       │                    │
     │                  │ ──────────────────>│                    │
     │                  │                    │                    │
     │                  │                    │ ┌────────────────┐ │
     │                  │                    │ │ ExplorerContext │ │
     │                  │                    │ │ Menu (Portal)  │ │
     │                  │                    │ │ isRoot=!node   │ │
     │                  │                    │ └────────────────┘ │
     │                  │                    │                    │
     │  Click action    │                    │                    │
     │ ────────────────────────────────────────────────────────>│
     │                  │                    │                    │
     │                  │                    │                    │ handleContextMenuAction()
     │                  │                    │                    │ -> useFileOperations()
     │                  │                    │                    │ -> window.api.*
     │                  │                    │                    │
     │                  │                    │ closeMenu()        │
     │                  │                    │ <────────────────── │

Note: When targetNode is null (right-click on empty space or root area),
the context menu uses isRoot=true and shows New File / New Database /
New Folder / Paste actions.
```

---

## State Management

### Store Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                           workspaceStore                                 │
├─────────────────────────────────────────────────────────────────────────┤
│  State                          │  Actions                              │
│  ─────                          │  ───────                              │
│  rootPath: string | null        │  setWorkspace(result)                 │
│  rootName: string               │  clearWorkspace()                     │
│  files: FileNode[]              │  setSelectedFile(node)                │
│  selectedFile: FileNode | null  │  setFileOpenIntent(intent)            │
│  createContextDir: string|null  │  setCreateContextDir(dir|null)        │
│  fileOpenIntent: Intent | null  │  applyFileChanges(changes)            │
│  isLoading: boolean             │  setLoading(bool)                     │
│  isRestoring: boolean           │  setRestoring(bool)                   │
│  error: string | null           │  setError(msg)                        │
│  lastChangeSeq: number          │  setFocusNodeId(id)                   │
│  focusNodeId: string | null     │                                       │
│  rawFiles/searchableFiles       │  rescanWorkspace()                    │
├─────────────────────────────────┴───────────────────────────────────────┤
│  Selector Hooks (Optimized re-rendering)                                 │
│  ──────────────────────────────────────                                  │
│  useFiles(), useRootPath(), useRootName(), useSelectedFile(),           │
│  useCreateContextDir(), useWorkspaceLoading(), useWorkspaceRestoring(), │
│  useWorkspaceError()                                                     │
└─────────────────────────────────────────────────────────────────────────┘

`createContextDir` is the unified creation target for New File/New Folder actions.
- Folder selected → use folder path
- File selected → use parent folder path
- No valid context → fallback to `rootPath`

`focusNodeId` is used during startup restores and new-window launches so the tree can reveal the
relevant folder even when the actual open target is a file.

Workspace labels shown in `FolderSelector` are derived from `basename(workspace.path)` at render
time, so renamed or migrated workspace folders always display the latest on-disk folder name.

┌─────────────────────────────────────────────────────────────────────────┐
│                              dragStore                                   │
├─────────────────────────────────────────────────────────────────────────┤
│  State                          │  Actions                              │
│  ─────                          │  ───────                              │
│  containerLeft: number          │  setContainerLeft(x)                  │
│  isDragging: boolean            │  setDragging(bool)                    │
│  isExternalDrag: boolean        │  setExternalDrag(bool)                │
│  dropTarget: DropTarget | null  │  setDropTarget(target)                │
│                                 │  reset()                              │
├─────────────────────────────────┴───────────────────────────────────────┤
│  DropTarget = { id, rowIndex, visibleDescendantCount, level }           │
└─────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────┐
│                          contextMenuStore                                │
├─────────────────────────────────────────────────────────────────────────┤
│  State                          │  Actions                              │
│  ─────                          │  ───────                              │
│  isOpen: boolean                │  openMenu(position, node|null)        │
│  position: { x, y }             │  closeMenu()                          │
│  targetNode: FileNode | null    │  (null target = root area menu)       │
└─────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────┐
│                           clipboardStore                                 │
├─────────────────────────────────────────────────────────────────────────┤
│  State                          │  Actions                              │
│  ─────                          │  ───────                              │
│  copiedPath: string | null      │  setCopied(path, isDir)               │
│  copiedIsDir: boolean           │  clearCopied()                        │
└─────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────┐
│                           watchScopeStore                                │
├─────────────────────────────────────────────────────────────────────────┤
│  State                          │  Actions                              │
│  ─────                          │  ───────                              │
│  expandedFolderPaths: string[]  │  onToggle(path)                       │
│                                 │  setExpandedFolderPaths(paths)        │
│                                 │  clear()                              │
└─────────────────────────────────────────────────────────────────────────┘
```

### Data Transformation

```
FileNode[] (flat)                    TreeNode[] (nested)
┌─────────────────────┐              ┌─────────────────────────────┐
│ { id: '/a',         │              │ { id: '/a',                 │
│   name: 'a',        │              │   name: 'a',                │
│   parent: null,     │   buildTree  │   children: [               │
│   isDir: true }     │  ──────────> │     { id: '/a/b',           │
│ { id: '/a/b',       │              │       name: 'b',            │
│   name: 'b',        │              │       children: [...] }     │
│   parent: '/a',     │              │   ]                         │
│   isDir: true }     │              │ }                           │
└─────────────────────┘              └─────────────────────────────┘
         ▲                                       │
         │                                       │
    workspaceStore                         FileTree.tsx
    (stored flat)                         (rendered nested)
```

---

## Component Hierarchy

```
Explorer.tsx (Orchestrator)
├── WorkspaceStartupGate.tsx     # Launch-context restore + first-workspace setup gate
│   └── FirstWorkspaceSetupModal # Review Desktop default or choose a parent folder
├── FolderSelector.tsx            # Folder selection dropdown
├── Search row                    # Opens FilePicker (same as ⌘P)
├── ExplorerCreateButton.tsx      # "Add new" row + create menu
├── Files header                  # Section label + Refresh
├── TreeContainer.tsx             # Tree container + root drop highlight
│   ├── FolderHighlight.tsx       # Drop target visual feedback overlay
│   └── FileTree.tsx              # react-arborist tree
│       ├── FileNode.tsx          # Node renderer (context menu, inline edit)
│       ├── ExplorerContextMenu   # Right-click menu (Portal to body)
│       │   ├── New File          # (folder only)
│       │   ├── New Folder        # (folder only)
│       │   ├── Copy              # Cmd+C
│       │   ├── Paste             # Cmd+V
│       │   ├── Rename            # Enter
│       │   └── Move to Trash     # Cmd+Backspace
│       └── ExplorerContextMenu   # Root area context menu (empty space right-click)
│           ├── New File
│           ├── New Database      # Hover → view-type submenu
│           ├── New Folder
│           └── Paste              # Cmd+V (disabled when clipboard empty)
├── ExplorerContextMenu           # Empty state context menu (no files in workspace)
│   ├── New File
│   ├── New Database              # Hover → view-type submenu
│   ├── New Folder
│   └── Paste                      # Cmd+V (disabled when clipboard empty)
```

---

## File Reference

| File | Purpose |
|------|---------|
| `Explorer.tsx` | Main explorer UI, workspace actions, layout |
| `WorkspaceStartupGate.tsx` | Resolves launch context, restores the last workspace, or blocks on initial workspace creation |
| `components/FirstWorkspaceSetupModal.tsx` | First-launch modal that defaults to Desktop and requires workspace creation before continuing |
| `components/FileTree.tsx` | react-arborist wrapper, flat->nested, all handlers |
| `components/FileNode.tsx` | Node renderer, context menu, inline rename |
| `components/FolderSelector.tsx` | Workspace selection dropdown |
| `components/ExplorerCreateButton.tsx` | "Add new" sidebar row and its create menu |
| `components/FolderHighlight.tsx` | Drop target overlay |
| `components/TreeContainer.tsx` | Tree container with root drop highlight (no bottom fade) |
| `components/context-menu/ExplorerContextMenu.tsx` | Right-click context menu (Liquid Glass) |
| `hooks/useOpenDirectory.ts` | Directory picker IPC wrapper |
| `hooks/useFileWatcher.ts` | File change subscription lifecycle |
| `hooks/useMoveFile.ts` | File move IPC + toast notifications + tab path sync |
| `hooks/useFileOperations.ts` | File operations + unified context-based create actions |
| `hooks/useExplorerShortcuts.ts` | Keyboard shortcuts (Cmd+C, Cmd+V with internal/system clipboard priority, Enter, Cmd+Backspace) |
| `hooks/useExternalDrop.ts` | Finder-to-tree drag-and-drop import with folder highlight feedback |
| `stores/workspaceStore.ts` | Zustand - workspace state + create target context |
| `stores/watchScopeStore.ts` | Zustand - expanded folder paths used for focused large-workspace watching |
| `stores/dragStore.ts` | Zustand - drag state |
| `stores/contextMenuStore.ts` | Zustand - context menu state |
| `stores/clipboardStore.ts` | Zustand - clipboard for copy/paste |
| `utils/createTargetDir.ts` | Shared resolver for context-first create target directory |
| `utils/surgicalUpdate.ts` | Efficient array update (O(1) lookup, sort preservation) |
| `utils/workspaceContext.ts` | Saves current tabs before workspace switches and updates window workspace context |
| `styles/explorer.css` | Context menu Liquid Glass styling |

---

## Context Menu Actions

| Action | Folder | File | Root Area | Shortcut | IPC Channel |
|--------|:------:|:----:|:---------:|----------|-------------|
| New File | O | X | O | - | `fs:file:create` |
| New Database | O | X | O | - | `database:create` (hover → view-type submenu) |
| New Folder | O | X | O | - | `fs:folder:create` |
| Copy | O | O | X | `Cmd+C` | (in-memory clipboard) |
| Paste | O | O | O | `Cmd+V` | `fs:file:copy` (internal) / `fs:file:import` (system clipboard) |
| Rename | O | O | X | `Enter` | `fs:file:move` |
| Move to Trash | O | O | X | `Cmd+Backspace` / `Backspace` (after confirmation) | `fs:file:delete` |

Root area context menu triggers when right-clicking on empty space in the file tree or in an empty workspace. It uses `isRoot=true` prop on `ExplorerContextMenu` to show New File / New Database / New Folder / Paste actions. Paste is disabled when no copied path is available.

All create entry points (header buttons, tree/root context menu, empty-state context menu, editor `⌘N`/new note) now resolve target directory through the same context-first rule.

**Tab sync behaviors:**
- **Rename**: After successful `moveFile`, calls `tabStore.rebasePaths()` to update tab IDs, names, and parent names
- **Move to Trash**: Every delete entry point (context menu, `Backspace`, `Cmd+Backspace`, Delete Database) opens the shared `ConfirmDialog` via `trashConfirmStore` / `TrashConfirmDialog`. Multi-selection lists the names. While trashing, buttons are locked and Escape/outside click are ignored; a new request is ignored while one is open. Targets that fail stay in the dialog for retry or cancel. Focus returns to the tree row afterwards. The managed `.maek` folder is skipped with the existing info toast. Before deletion, `deleteFile` checks `tabStore.getTabsUnderPath()` for open tabs. Blocks with toast if any tab has unsaved changes. Closes affected tabs before proceeding.
- **Drag-drop move**: After successful `moveFile`, calls `tabStore.rebasePaths()` for each moved item

---

## IPC Channels

| Channel | Direction | Purpose |
|---------|-----------|---------|
| `dialog:openDirectory` | R->M | Open folder picker |
| `dialog:pickDirectory` | R->M | Pick a parent folder without opening it as a workspace |
| `session:getLastWorkspace` | R->M | Get saved path |
| `session:setLastWorkspace` | R->M | Save workspace path |
| `window:getLaunchContext` | R->M | Resolve workspace/file/folder targets passed to a new window |
| `window:setWorkspaceContext` | R->M | Keep the main process aware of the active workspace for the current window |
| `workspace:openPath` | R->M | Open specific path |
| `workspace:getBootstrapState` | R->M | Determine whether first-workspace setup is required |
| `workspace:createInitial` | R->M | Create and open the initial workspace under a chosen parent directory |
| `fs:watch:start` | R->M | Start file watcher |
| `fs:watch:updateScope` | R->M | Update focused watch roots for reduced large-workspace mode |
| `fs:watch:stop` | R->M | Stop file watcher |
| `fs:changes` | M->R | File tree structure changes broadcast |
| `fs:rescan:directory` | R->M | Shallow rescan for orphan parent recovery |
| `fs:rescan:workspace` | R->M | Full async workspace rescan for manual refresh |
| `fs:file:contentChanged` | M->R | File content modification (external, filtered for self-writes) |
| `fs:file:move` | R->M | Move/rename file or folder |
| `fs:file:delete` | R->M | Delete file (move to trash) |
| `fs:file:copy` | R->M | Copy file/folder |
| `fs:file:import` | R->M | Import external file (preserves original name, conflict → "name 2.ext") |
| `clipboard:readFilePaths` | R->M | Read file paths from system clipboard (Finder Cmd+C) |
| `fs:file:create` | R->M | Create new file |
| `fs:folder:create` | R->M | Create new folder |

> R->M: Renderer to Main, M->R: Main to Renderer

---

## Dependencies

| Package | Purpose |
|---------|---------|
| `react-arborist` | Virtualized tree component. `patches/react-arborist+3.4.3.patch` (ESM and CJS builds) adds folder-only drop targets, outer-area drop, padding-aware drop container, and a selective `TreeApi.update`: only `data`, accessors and `disableDrag` rebuild nodes; open state and search rebuild the visible list; width/height-only changes skip row re-renders. Covered by `npm run test:resize-memory`. |
| `react-virtualized-auto-sizer` | Responsive sizing |
| `chokidar` | File system watching (Main) |
| `zustand` | State management |
| `lucide-react` | Context menu icons |

---

## Related Files (Outside Feature)

| File | Purpose |
|------|---------|
| `src/main/index.ts` | IPC handlers |
| `src/main/fs/watchPolicy.ts` | Watch policy builder for full vs reduced mode |
| `src/main/fs/watchService/index.ts` | Utility-process watcher session manager |
| `src/main/workers/fileWatcherWorker.ts` | Chokidar worker entry point |
| `src/main/fs/fileWatcher.ts` | Legacy in-process watcher implementation |
| `src/main/fs/fileSystem.ts` | Async workspace scan and shallow rescan helpers |
| `src/main/fs/eventDam.ts` | Event batching |
| `src/main/fs/moveValidation.ts` | Move validation |
| `src/preload/index.ts` | IPC bridge |
| `src/shared/types.ts` | Shared types |
| `src/renderer/features/editor/stores/tabStore.ts` | Tab store (synced on rename, move, delete) |

## Duplicate, reveal and shared indexes

- File/folder context menus include Duplicate and Reveal in Finder. Cmd+D works
  with a focused tree selection. Duplicate acts on the selected roots, removes
  descendant duplicates, saves affected open buffers first, and leaves the
  clipboard unchanged. Managed settings cannot be duplicated.
- Copy/import naming is serialized per canonical destination directory. Files
  use exclusive creation and folders reserve a fresh top-level directory.
  Conflicts receive numbered names; existing destinations are never overwritten.
  Directory copies keep nested relative paths and empty folders. Copying a
  directory into itself, including a symlink alias, is rejected. A filesystem
  error can leave a partial new copy; the original is retained.
- Tab context menus include Show in File Tree and Reveal in Finder. Tree reveal
  opens the sidebar, expands ancestors (including database folders),
  scrolls and selects the target. Hidden paths explain the Show hidden files
  setting; files outside the workspace are reported without changing it.
- Content-only/idempotent batches retain raw/visible tree identity. Nested tree
  construction reuses unchanged branches; lookup and Fuse indexes are shared
  for an immutable projection, including across picker mounts.
- Main scanning and database discovery reuse `directoryIndex.ts`. Listings are
  checked by directory inode/device/mtime/ctime/size and bounded to 4096 entries.
  Changes to a file body do not invalidate its directory listing; structural
  changes are detected before a listing is reused. No file bodies are cached.

`node --test scripts/workspace-experience.test.mjs` covers these data contracts,
including structure batches, hidden-path guidance and database ancestor reveal.
Finder UI and physical native directory drops remain manual integration checks.
