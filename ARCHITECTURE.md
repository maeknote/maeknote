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
│  └───────────────────────────────────────────────────────────────────┘  │
│                                    │ IPC                                  │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │                     The Face (Electron Renderer)                    │  │
│  │  ┌───────────┐  ┌─────────────┐  ┌────────────┐  ┌────────────┐  │  │
│  │  │  Explorer │  │    Editor   │  │    Chat    │  │  Settings  │  │  │
│  │  └───────────┘  └─────────────┘  └────────────┘  └────────────┘  │  │
│  └───────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────┘
                                    │ HTTPS (Direct)
                         ┌──────────┴──────────┐
                         │   LLM Providers     │
                         │ (OpenAI, Anthropic, │
                         │  Google, Groq...)   │
                         └─────────────────────┘
```

### Component Roles

| Layer | Component | Role |
|-------|-----------|------|
| **Shell** | Electron Main | FS I/O, local indexing, direct LLM API communication |
| **Face** | Renderer | React + Tiptap, pure presentation |

---

## 2. Data Strategy

### A. File Format (User-Visible)

- **Format:** Standard Markdown with YAML Frontmatter (`.md`)
- **Philosophy:** "The file is the source of truth"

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
- **Location:** Created in each root folder when a workspace is opened

| File | Purpose |
|------|---------|
| `config.json` | Workspace metadata (version, name, creation date). Managed by `maekManager.ts` |
| `tabs.json` | Tab session persistence (open tabs, active tab). Saved/loaded by `maekManager.ts` |
| `structure.json` | Knowledge graph mapping connections between files (backlinks, folder hierarchy) - Planned |
| `maek.vec` | Local embeddings (sqlite-vec), for fast and cheap search - Planned |

### C. Workspace Registry

- All opened workspaces are registered in `electron-store` (`maekWorkspaces` array)
- Each workspace entry contains `{ path, name }`
- Managed via IPC: `workspace:register`, `workspace:unregister`, `workspace:getAll`

---

## 3. Key Data Flows

### A. "Sync" Loop (Indexing)

**Trigger:** User saves a file

**Actions:**
1. Extract YAML + content
2. Update `.maek/structure.json` (relationships)
3. Update `.maek/maek.vec` (embeddings)

### B. "Agent" Loop (Execution)

**Trigger:** User asks a question in chat

**Actions:**
1. Search relevant context from local `.maek/maek.vec`
2. Read structural context from `structure.json`
3. Call LLM provider directly with **user's API key**
4. Display streaming response in UI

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
maek-note/
├── src/
│   ├── main/            # Electron main process
│   │   ├── ai/          # LLM integration (chat handler, SQLite DB, provider registry)
│   │   ├── fs/          # File system operations
│   │   └── maek/        # .maek folder management
│   ├── preload/         # IPC bridge (security layer)
│   ├── shared/          # Types, constants, AI model definitions
│   └── renderer/        # React UI
│       ├── shared/      # Design system & shared components
│       ├── features/    # Feature modules (editor, explorer, settings, chat)
│       └── layouts/     # MainLayout (3-column resizable)
│
├── design-dashboard/    # Dev tool: design system inspector
├── dev-dashboard/       # Dev tool: raw data inspector (electron-store, SQLite)
└── docs/                # Documentation (see AGENTS.md for navigation)
```

---

## Related Documents

- [AGENTS.md](./AGENTS.md) - Documentation navigation guide
- [docs/FRONTEND.md](./docs/FRONTEND.md) - Frontend architecture and conventions
- [docs/design-docs/](./docs/design-docs/) - Design decisions and rationale
