# MAEK System Architecture (Local)

> System topology, data flows, architecture decisions

---

## 1. High-Level Architecture

MAEK adopts a **local-first** architecture. All data and logic run on the user's machine. The app does not call external AI APIs; network access is limited to update checks and links the user opens.

```
┌─────────────────────────────────────────────────────────────────────┐
│                            User Machine                              │
│  ┌───────────────────────────────────────────────────────────────┐  │
│  │                    The Shell (Electron Main)                    │  │
│  │  ┌─────────┐  ┌────────────┐  ┌─────────────┐  ┌───────────┐  │  │
│  │  │ FS I/O  │  │ File Watch │  │ Local Index │  │  Preview  │  │  │
│  │  └─────────┘  └────────────┘  └─────────────┘  └───────────┘  │  │
│  │                    │                                            │  │
│  │                    ▼ utilityProcess                             │  │
│  │             Chokidar Watch Worker                               │  │
│  └───────────────────────────────────────────────────────────────┘  │
│                                    │ IPC                              │
│  ┌───────────────────────────────────────────────────────────────┐  │
│  │                  The Face (Electron Renderer)                   │  │
│  │      ┌─────────────────────┐   ┌───────────────────────────┐   │  │
│  │      │ Sidebar (Explorer)  │   │ Document area (Editor)    │   │  │
│  │      └─────────────────────┘   └───────────────────────────┘   │  │
│  └───────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────┘
```

### Component Roles

The renderer requests file operations through feature-specific preload methods. Main independently
validates the registered document and its file authority; see
[Renderer File Authority](docs/design-docs/renderer-file-authority.md).

| Layer | Component | Role |
|-------|-----------|------|
| **Shell** | Electron Main | FS I/O, watch session orchestration, local indexing, preview serving |
| **Shell Worker** | File Watcher utility process | Chokidar event capture outside the main event loop. One process per workspace root, shared by every window on that root (each window keeps its own session and focused scope); it exits with its last session |
| **Face** | Renderer | React + Tiptap, pure presentation. Two columns: sidebar and document area |

---

## 2. Data Strategy

### A. File Format (User-Visible)

- **Format:** Standard Markdown with YAML Frontmatter (`.md`)
- **Philosophy:** "The file is the source of truth"
- **Embedded Assets:** Note-local images are copied into a sibling `assets/` directory and referenced
  from markdown using relative paths

```markdown
---
title: "Product Vision"
tags: ["strategy", "mvp"]
status: "draft"
last_modified: 2024-05-20
---
# Content starts here...
```

### B. `.maek` Folder (Hidden Structure)

- **Role:** Store workspace settings and "connective tissue" that can't be represented in Markdown
- **Location:** Created when a workspace is initialized, either after manual folder open or during first-workspace setup

| File | Purpose |
|------|---------|
| `config.json` | Workspace metadata (version, name, creation date). Managed by `maekManager.ts` |
| `tabs.json` | v6 document metadata and ordered single/split view compositions. Shared validation/migration in `src/shared/tabSession.ts`; atomic writes and legacy backup in `maekManager.ts` |
| `database.sqlite` | Per-workspace SQLite index for the database feature (rows, schema, view config). Managed by `databaseDb.ts` |
| `recentFiles.json` | Per-workspace recency stats (open count, last-opened time) consumed by file/note pickers. Windows send open/remove/clear operations that main merges |
| `editor-state.json` | Per-note editor UI state (collapsed headings), keyed by workspace-relative path and merged from patches |

All `.maek` JSON files are written through a per-file queue in `maekManager.ts` and replaced atomically (temp file + rename), so concurrent windows and crashes never leave a half-written or lost update.
| `structure.json` | Knowledge graph mapping connections between files (backlinks, folder hierarchy) - Planned |
| `maek.vec` | Local embeddings (sqlite-vec), for fast and cheap search - Planned |

### C. Workspace Registry

- All opened workspaces are registered in `electron-store` (`maekWorkspaces` array)
- Each workspace entry contains `{ path, name }`
- `lastWorkspacePath` stores the restore target for the next launch
- `hasCompletedInitialWorkspaceSetup` prevents bootstrap logic from re-running after the first successful setup
- Managed via IPC: `workspace:register`, `workspace:unregister`, `workspace:getAll`

---

## 3. Key Data Flows

### A. Workspace Startup Loop

**Trigger:** App launch

**Actions:**
1. Normalize persisted workspace state in `electron-store`
2. Decide whether first-workspace setup is required
3. Either restore `lastWorkspacePath`, open a window launch target, or show the first-workspace setup modal
4. Initialize `.maek`, seed the bundled guide on first workspace creation, and register the workspace
5. Scan the workspace asynchronously before the renderer starts file watching

### A2. File Watch Loop

**Trigger:** Workspace opened or tree watch scope changes

**Actions:**
1. Main records workspace scan metrics and builds a watch policy
2. `UtilityProcessWatchService` starts `src/main/workers/fileWatcherWorker.ts` through Electron `utilityProcess`
3. Small workspaces watch the full workspace; large workspaces watch the root shallowly plus focused paths for open files, database folders, and expanded folders
4. Worker emits raw add/delete events to main, where `eventDam.ts` batches and deduplicates them before `fs:changes`
5. Renderer applies surgical updates; missing parent branches trigger a shallow directory rescan, while the Explorer refresh button can request a full async workspace rescan

### B. "Sync" Loop (Indexing)

**Trigger:** User saves a file

**Actions:**
1. Extract YAML + content
2. Update `.maek/structure.json` (relationships)
3. Update `.maek/maek.vec` (embeddings)

### B2. "Asset Import" Loop

**Trigger:** User inserts an image into a markdown note

**Actions:**
1. Renderer collects dropped, pasted, or picked image files
2. Main process copies image bytes into `<note-dir>/assets/`
3. Renderer inserts a markdown image node that points to the relative asset path
4. The markdown file remains the source of truth while binary assets stay local on disk

---

## 4. Strategic Constraints

| Constraint | Implementation |
|------------|----------------|
| **Privacy** | 100% local processing. Notes and files never leave the machine |
| **Cost** | No paid API calls from the app |
| **Latency** | Disk and local indexing only |

---

## 5. Directory Overview

```
maeknote-app/
├── src/
│   ├── main/            # Electron main process
│   │   ├── fs/          # File system scanning, watcher policy, watcher service
│   │   ├── workers/     # Electron utility-process entry points
│   │   ├── preview/     # Preview source resolution and renderer strategy selection
│   │   │   └── mediaStreams.ts  # Authorized video range streaming over maek-media
│   │   ├── maek/        # .maek folder management
│   │   └── onboarding/  # Bundled guide seeding for first workspace creation
│   ├── preload/         # IPC bridge (security layer)
│   ├── shared/          # IPC contracts
│   └── renderer/        # React UI
│       ├── shared/      # Design system & shared components
│       ├── features/    # Feature modules (editor, explorer, settings, database, search, onboarding, updater)
│       └── layouts/     # MainLayout (sidebar + document area)
│
└── docs/                # Documentation (see AGENTS.md for navigation)
```

---

## Related Documents

- [AGENTS.md](./AGENTS.md) - Documentation navigation guide
- [docs/FRONTEND.md](./docs/FRONTEND.md) - Frontend architecture and conventions
- [docs/design-docs/](./docs/design-docs/) - Design decisions and rationale
