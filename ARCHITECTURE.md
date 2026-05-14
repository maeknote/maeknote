# MAEK System Architecture (Local)

> System topology, data flows, architecture decisions

---

## 1. High-Level Architecture

MAEK adopts a **local-first** architecture. All data and logic run on the user's machine, with only LLM calls going out to external APIs via the BYOK (Bring Your Own Key) model.

```
┌─────────────────────────────────────────────────────────────────────────┐
│                              User Machine                                │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │                         The Shell (Electron Main)                   │  │
│  │  ┌─────────┐  ┌────────────┐  ┌─────────────┐  ┌──────────────┐  │  │
│  │  │ FS I/O  │  │ File Watch │  │ Local Index │  │  LLM Client  │  │  │
│  │  └─────────┘  └────────────┘  └─────────────┘  └──────────────┘  │  │
│  │                    │                                                │  │
│  │                    ▼ utilityProcess                                 │  │
│  │             Chokidar Watch Worker                                   │  │
│  │  ┌─────────────────┐                                              │  │
│  │  │  PTY Manager    │  (node-pty: shell spawn, I/O batching)       │  │
│  │  └─────────────────┘                                              │  │
│  └───────────────────────────────────────────────────────────────────┘  │
│                                    │ IPC                                  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │                     The Face (Electron Renderer)                    │  │
│  │  ┌───────────┐  ┌─────────────┐  ┌────────────┐  ┌────────────┐  │  │
│  │  │  Explorer │  │    Editor   │  │Chat/Terminal│  │  Settings  │  │  │
│  │  └───────────┘  └─────────────┘  └────────────┘  └────────────┘  │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────┘
                                    │ HTTPS (Direct)
                         ┌──────────┴──────────┐
                         │   LLM Providers     │
                         │ (OpenAI, Anthropic, │
                         │      Google)        │
                         └─────────────────────┘
```

### Component Roles

| Layer | Component | Role |
|-------|-----------|------|
| **Shell** | Electron Main | FS I/O, watch session orchestration, local indexing, direct LLM API communication, PTY management |
| **Shell Worker** | File Watcher utility process | Chokidar event capture outside the main event loop |
| **Face** | Renderer | React + Tiptap, pure presentation, xterm.js terminal |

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
| `tabs.json` | Tab session persistence (open tabs, active tab). Saved/loaded by `maekManager.ts` |
| `database.sqlite` | Per-workspace SQLite index for the database feature (rows, schema, view config). Managed by `databaseDb.ts` |
| `recentFiles.json` | Per-workspace recency stats (open count, last-opened time) consumed by file/note pickers |
| `structure.json` | Knowledge graph mapping connections between files (backlinks, folder hierarchy) - Planned |
| `maek.vec` | Local embeddings (sqlite-vec), for fast and cheap search - Planned |

### C. Workspace Registry

- All opened workspaces are registered in `electron-store` (`maekWorkspaces` array)
- Each workspace entry contains `{ path, name }`
- `lastWorkspacePath` stores the restore target for the next launch
- `hasCompletedInitialWorkspaceSetup` prevents bootstrap logic from re-running after the first successful setup
- Managed via IPC: `workspace:register`, `workspace:unregister`, `workspace:getAll`

### D. AI Catalog

- Provider/model metadata lives in `src/shared/ai/catalog.ts` and `src/shared/ai/providers/*`
- `src/shared/ai-models.ts` is a compatibility wrapper consumed by renderer and main
- Provider smoke tests run in the main process via `src/main/ai/smokeTest.ts`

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

### C. "Agent" Loop (Execution)

**Trigger:** User asks a question in chat

**Actions:**
1. Search relevant context from local `.maek/maek.vec`
2. Read structural context from `structure.json`
3. Serialize attached files/snippets into structured prompt content
4. Call LLM provider directly with **user's API key**
5. Optionally stream multipart image input for the most recent user message
6. Suggest file edits using filepath-annotated fenced code blocks so the renderer can preview/apply them
7. Display streaming response in UI

---

## 4. Strategic Constraints

| Constraint | Implementation |
|------------|----------------|
| **Privacy** | 100% local processing. Only LLM calls go external |
| **Cost** | User pays LLM API key costs (BYOK) |
| **Latency** | Only LLM API call latency exists. UI handles via streaming |

---

## 5. Directory Overview

```
maeknote-app/
├── src/
│   ├── main/            # Electron main process
│   │   ├── ai/          # LLM integration (chat handler, SQLite DB, provider registry)
│   │   ├── fs/          # File system scanning, watcher policy, watcher service
│   │   ├── workers/     # Electron utility-process entry points
│   │   ├── preview/     # Preview source resolution and renderer strategy selection
│   │   ├── maek/        # .maek folder management
│   │   ├── onboarding/  # Bundled guide seeding for first workspace creation
│   │   └── terminal/    # PTY manager (node-pty)
│   ├── preload/         # IPC bridge (security layer)
│   ├── shared/          # IPC contracts + shared AI catalog
│   └── renderer/        # React UI
│       ├── shared/      # Design system & shared components
│       ├── features/    # Feature modules (editor, explorer, settings, chat, terminal, database, search, onboarding, updater)
│       └── layouts/     # MainLayout (3-column resizable)
│
└── docs/                # Documentation (see AGENTS.md for navigation)
```

---

## Related Documents

- [AGENTS.md](./AGENTS.md) - Documentation navigation guide
- [docs/FRONTEND.md](./docs/FRONTEND.md) - Frontend architecture and conventions
- [docs/design-docs/](./docs/design-docs/) - Design decisions and rationale
