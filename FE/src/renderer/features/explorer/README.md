# Explorer Feature

> Detailed implementation documentation for the file tree sidebar

---

## System Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│                              Renderer Process                            │
│  ┌─────────────────────────────────────────────────────────────────┐    │
│  │  Explorer.tsx (Orchestrator)                                     │    │
│  │  ┌─────────────────┐  ┌──────────────────────────────────────┐  │    │
│  │  │ FolderSelector  │  │ TreeContainer                        │  │    │
│  │  │                 │  │  ┌─────────────┐ ┌────────────────┐  │  │    │
│  │  │ [Open Folder]   │  │  │FolderHighlight│ FileTree       │  │  │    │
│  │  └────────┬────────┘  │  │ (overlay)   │ │  └─FileNode    │  │  │    │
│  │           │           │  └─────────────┘ └────────────────┘  │  │    │
│  └───────────┼───────────┴──────────────────────────────────────┘  │    │
│              │                                                       │    │
│  ┌───────────▼───────────┐     ┌─────────────────────────────────┐  │    │
│  │        Hooks          │     │           Stores (Zustand)       │  │    │
│  │  ┌─────────────────┐  │     │  ┌─────────────┐ ┌───────────┐  │  │    │
│  │  │useOpenDirectory │  │◄───►│  │workspaceStore│ │dragStore │  │  │    │
│  │  │useFileWatcher   │  │     │  │ - rootPath   │ │-isDragging│  │  │    │
│  │  │useMoveFile      │  │     │  │ - files      │ │-dropTarget│  │  │    │
│  │  └─────────────────┘  │     │  └─────────────┘ └───────────┘  │  │    │
│  └───────────┬───────────┘     └─────────────────────────────────┘  │    │
│              │                                                       │    │
└──────────────┼───────────────────────────────────────────────────────┘    │
               │ IPC (window.api)                                           │
┌──────────────▼───────────────────────────────────────────────────────────┐
│                              Main Process                                 │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────────────┐   │
│  │  IPC Handlers   │  │  fileWatcher.ts │  │  moveValidation.ts      │   │
│  │  (index.ts)     │  │  (chokidar)     │  │  (fs.rename)            │   │
│  └────────┬────────┘  └────────┬────────┘  └─────────────────────────┘   │
│           │                    │                                          │
│           │           ┌────────▼────────┐                                 │
│           │           │   eventDam.ts   │  ← Batching & Deduplication     │
│           │           │  (debounce)     │                                 │
│           │           └─────────────────┘                                 │
│           │                                                               │
│  ┌────────▼────────────────────────────────────────────────────────────┐ │
│  │                        File System (Node.js fs)                      │ │
│  └──────────────────────────────────────────────────────────────────────┘ │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## Data Flow Diagrams

### 1. Workspace Loading Flow

Flow when app starts or user clicks "Open Folder"

```
┌──────────┐     ┌──────────────────┐     ┌─────────────┐     ┌──────────────┐
│  User    │     │   Explorer.tsx   │     │   Hooks     │     │ Main Process │
└────┬─────┘     └────────┬─────────┘     └──────┬──────┘     └──────┬───────┘
     │                    │                      │                   │
     │  App Start         │                      │                   │
     │ ─────────────────► │                      │                   │
     │                    │                      │                   │
     │                    │  useEffect()         │                   │
     │                    │ ────────────────────►│                   │
     │                    │                      │                   │
     │                    │                      │ getLastWorkspace()│
     │                    │                      │ ─────────────────►│
     │                    │                      │                   │
     │                    │                      │ ◄─── path | null  │
     │                    │                      │                   │
     │                    │                      │ openWorkspacePath │
     │                    │                      │ ─────────────────►│
     │                    │                      │                   │
     │                    │                      │    ┌──────────────┴──────┐
     │                    │                      │    │ 1. Scan directory   │
     │                    │                      │    │ 2. Build FileNode[] │
     │                    │                      │    │ 3. Start watcher    │
     │                    │                      │    └──────────────┬──────┘
     │                    │                      │                   │
     │                    │                      │ ◄── ScanResult    │
     │                    │                      │                   │
     │                    │  setWorkspace()      │                   │
     │                    │ ◄────────────────────│                   │
     │                    │                      │                   │
     │  ◄─── UI Update    │                      │                   │
     │      (FileTree)    │                      │                   │
```

### 2. File Watching Flow

Flow when external file changes are detected and UI updates

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│ File System  │     │ Main Process │     │  eventDam    │     │   Renderer   │
└──────┬───────┘     └──────┬───────┘     └──────┬───────┘     └──────┬───────┘
       │                    │                    │                    │
       │  File changed      │                    │                    │
       │ ──────────────────►│                    │                    │
       │                    │                    │                    │
       │                    │  chokidar event    │                    │
       │                    │ ──────────────────►│                    │
       │                    │                    │                    │
       │                    │                    │ ┌────────────────┐ │
       │                    │                    │ │ Accumulate     │ │
       │                    │                    │ │ events for     │ │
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
       │                    │                    │ ──────────────────►│
       │                    │                    │                    │
       │                    │                    │    ┌───────────────┴───────┐
       │                    │                    │    │ useFileWatcher        │
       │                    │                    │    │   ↓                   │
       │                    │                    │    │ applyFileChanges()    │
       │                    │                    │    │   ↓                   │
       │                    │                    │    │ surgicalUpdate()      │
       │                    │                    │    │   - O(1) index lookup │
       │                    │                    │    │   - Minimal mutations │
       │                    │                    │    │   ↓                   │
       │                    │                    │    │ FileTree re-renders   │
       │                    │                    │    └───────────────────────┘
```

### 3. Drag-and-Drop Flow

Flow when user drags and drops files/folders

```
┌──────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│  User    │     │  FileNode    │     │   Stores     │     │ Main Process │
└────┬─────┘     └──────┬───────┘     └──────┬───────┘     └──────┬───────┘
     │                  │                    │                    │
     │  Drag start      │                    │                    │
     │ ────────────────►│                    │                    │
     │                  │                    │                    │
     │                  │ setDragging(true)  │                    │
     │                  │ ──────────────────►│ dragStore          │
     │                  │                    │                    │
     │  Drag over       │                    │                    │
     │  folder          │                    │                    │
     │ ────────────────►│                    │                    │
     │                  │                    │                    │
     │                  │ setDropTarget()    │                    │
     │                  │ ──────────────────►│ dragStore          │
     │                  │                    │    │               │
     │                  │                    │    ▼               │
     │                  │                    │ FolderHighlight    │
     │                  │                    │ renders overlay    │
     │                  │                    │                    │
     │  Drop            │                    │                    │
     │ ────────────────►│                    │                    │
     │                  │                    │                    │
     │                  │  FileTree.onMove() │                    │
     │                  │ ──────────────────►│                    │
     │                  │                    │                    │
     │                  │                    │ useMoveFile()      │
     │                  │                    │ ──────────────────►│
     │                  │                    │                    │
     │                  │                    │    ┌───────────────┴───────┐
     │                  │                    │    │ 1. validateMove()     │
     │                  │                    │    │ 2. fs.rename()        │
     │                  │                    │    │ 3. Watcher detects    │
     │                  │                    │    └───────────────┬───────┘
     │                  │                    │                    │
     │                  │                    │ ◄─── fs:changes    │
     │                  │                    │      (auto-update) │
     │                  │                    │                    │
     │                  │ setDragging(false) │                    │
     │                  │ ──────────────────►│ dragStore          │
     │                  │                    │                    │
     │  ◄─── UI updated │                    │                    │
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
│  selectedFile: FileNode | null  │  applyFileChanges(changes)            │
│  isLoading: boolean             │  setLoading(bool)                     │
│  isRestoring: boolean           │  setRestoring(bool)                   │
│  error: string | null           │  setError(msg)                        │
│  lastChangeSeq: number          │                                       │
├─────────────────────────────────┴───────────────────────────────────────┤
│  Selector Hooks (optimized re-renders)                                   │
│  ──────────────────────────────────────                                  │
│  useFiles(), useRootPath(), useRootName(), useSelectedFile(),           │
│  useWorkspaceRestoring(), useWorkspaceError()                           │
└─────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────┐
│                              dragStore                                   │
├─────────────────────────────────────────────────────────────────────────┤
│  State                          │  Actions                              │
│  ─────                          │  ───────                              │
│  containerLeft: number          │  setContainerLeft(x)                  │
│  isDragging: boolean            │  setDragging(bool)                    │
│  dropTarget: DropTarget | null  │  setDropTarget(target)                │
│                                 │  reset()                              │
├─────────────────────────────────┴───────────────────────────────────────┤
│  DropTarget = { id, rowIndex, visibleDescendantCount, level }           │
└─────────────────────────────────────────────────────────────────────────┘
```

### Data Transformation

```
FileNode[] (flat)                    TreeNode[] (nested)
┌─────────────────────┐              ┌─────────────────────────────┐
│ { id: '/a',         │              │ { id: '/a',                 │
│   name: 'a',        │              │   name: 'a',                │
│   parent: null,     │   buildTree  │   children: [               │
│   isDir: true }     │  ──────────► │     { id: '/a/b',           │
│ { id: '/a/b',       │              │       name: 'b',            │
│   name: 'b',        │              │       children: [...] }     │
│   parent: '/a',     │              │   ]                         │
│   isDir: true }     │              │ }                           │
└─────────────────────┘              └─────────────────────────────┘
         ▲                                       │
         │                                       │
    workspaceStore                         FileTree.tsx
    (stores flat)                       (renders nested)
```

---

## Component Hierarchy

```
Explorer.tsx (Orchestrator)
├── FolderSelector.tsx      # Folder selection dropdown
├── TreeContainer.tsx       # Tree container + root drop highlight
│   ├── FolderHighlight.tsx # Drop target visual feedback overlay
│   └── FileTree.tsx        # react-arborist tree
│       └── FileNode.tsx    # Individual node renderer
```

---

## File Reference

| File | Purpose |
|------|---------|
| `Explorer.tsx` | Main orchestrator, state restoration, layout |
| `FileTree.tsx` | react-arborist wrapper, flat→nested conversion |
| `FileNode.tsx` | Node renderer, drag handle, selection styles |
| `FolderSelector.tsx` | Workspace selection dropdown |
| `FolderHighlight.tsx` | Drop target overlay |
| `TreeContainer.tsx` | Adaptive container |
| `useOpenDirectory.ts` | Directory picker IPC wrapper |
| `useFileWatcher.ts` | File change subscription lifecycle |
| `useMoveFile.ts` | File move IPC + toast notifications |
| `workspaceStore.ts` | Zustand - workspace state |
| `dragStore.ts` | Zustand - drag state |
| `surgicalUpdate.ts` | Efficient array updates (O(1) lookup, maintains sort) |

---

## IPC Channels

| Channel | Direction | Purpose |
|---------|-----------|---------|
| `dialog:openDirectory` | R→M | Open folder picker |
| `session:getLastWorkspace` | R→M | Get persisted path |
| `session:setLastWorkspace` | R→M | Save workspace path |
| `workspace:openPath` | R→M | Open specific path |
| `fs:watch:start` | R→M | Start file watcher |
| `fs:watch:stop` | R→M | Stop file watcher |
| `fs:changes` | M→R | Broadcast file changes |
| `fs:file:move` | R→M | Move file/folder |

> R→M: Renderer to Main, M→R: Main to Renderer

---

## Dependencies

| Package | Purpose |
|---------|---------|
| `react-arborist` | Virtualized tree component |
| `react-virtualized-auto-sizer` | Responsive sizing |
| `chokidar` | File system watching (Main) |
| `zustand` | State management |

---

## Related Files (Outside Feature)

| File | Purpose |
|------|---------|
| `FE/src/main/index.ts` | IPC handlers |
| `FE/src/main/fs/fileWatcher.ts` | Watcher implementation |
| `FE/src/main/fs/eventDam.ts` | Event batching |
| `FE/src/main/fs/moveValidation.ts` | Move validation |
| `FE/src/preload/index.ts` | IPC bridge |
| `FE/src/shared/types.ts` | Shared types |
