# MAEK Frontend Structure Guide

> This document defines **how to organize and extend** the folder structure, not just list current folders.

---

## 1. Global Principles

- **Locality**: Everything for a feature lives in that feature's folder (UI, state, hooks, services, IPC wrappers).
- **Unidirectional Flow**: `shared` → `lib` → `features` → `app` → `main.tsx`. Never import backwards.
- **Feature Isolation**: Import features only through `index.ts` barrel files, never internal paths.
- **Promote on Reuse**: Start in feature folder. Move to `components/` or `lib/` only when 2+ features need it.
- **Flat Renderer**: No nested `src/` inside `renderer/`.

---

## 2. Directory Structure

```
src/
├── main/                     # [Electron Main] Node.js process
│                             # - Window management, IPC handlers
│                             # - Spawns Python backend
│
├── preload/                  # [Bridge] Secure IPC bridge
│                             # - contextBridge API exposure
│                             # - Type definitions for IPC channels
│
├── shared/                   # [Shared] Main + Renderer common code
│   ├── types/                # - IPC interfaces, domain models
│   └── constants/            # - IPC channel names
│                             # ⚠️ ONLY types/constants, NO logic
│
└── renderer/                 # [Renderer] React UI
    │
    ├── main.tsx              # Entry point (mounts React to DOM)
    │                         # - Keep at root for Vite compatibility
    │
    ├── app/                  # [App Core] Global setup
    │   ├── App.tsx           # - Root component with Providers
    │   ├── providers/        # - Theme, Auth, QueryClient providers
    │   └── router/           # - Routing logic (if needed)
    │
    ├── assets/               # [Static] Images, fonts, global CSS
    │   ├── main.css          # - Tailwind imports
    │   └── base.css          # - CSS variables, resets
    │
    ├── components/           # [Shared UI] Reusable dumb components
    │   ├── ui/               # - shadcn/ui atomic elements
    │   │                     # - Button, Panel, PanelToggle, etc.
    │   └── icons/            # - Custom SVG icons
    │                         # ℹ️ Only components used by 2+ features
    │
    ├── lib/                  # [Utils] Framework-agnostic helpers
    │   └── utils.ts          # - cn(), formatters, pure functions
    │                         # ℹ️ No React, no feature imports
    │
    ├── layouts/              # [Layouts] Page-level templates
    │   └── MainLayout.tsx    # - 3-column resizable layout
    │                         # ℹ️ Structural shells, not business logic
    │
    └── features/             # [Features] Business logic domains
        │                     # ℹ️ Each feature is self-contained
        │                     # ℹ️ Internal structure is FLEXIBLE
        │
        ├── editor/           # Tiptap editor feature
        │   ├── components/   # - EditorCanvas, Toolbar, StatusBar
        │   ├── extensions/   # - Custom Tiptap extensions
        │   ├── hooks/        # - useEditorState, useAutoSave
        │   ├── stores/       # - Zustand store
        │   ├── api/          # - IPC wrappers (save, load)
        │   └── index.ts      # - Public API (barrel export)
        │
        ├── explorer/         # Left sidebar file explorer
        │   ├── components/   # - FileTree, FileNode, FolderSelector...
        │   ├── hooks/        # - useOpenDirectory, useFileWatcher, useMoveFile
        │   ├── stores/       # - workspaceStore, dragStore
        │   ├── utils/        # - surgicalUpdate
        │   ├── README.md     # - Feature documentation
        │   └── index.ts      # - Public API
        │
        └── ai-sidebar/       # Right gutter AI panel
            ├── components/   # - ContextPanel, ChatInput
            ├── hooks/        # - useContextRetrieval
            ├── stores/       # - Chat state
            └── index.ts      # - Public API
```

---

## 3. Feature Folder Expansion

Feature internal structure is **not fixed**. Add folders as needed:

```
features/<feature-name>/
├── components/     # Feature-specific UI
├── hooks/          # Feature-specific hooks (useXxx)
├── stores/         # Zustand stores
├── api/            # IPC/HTTP call wrappers
├── services/       # Pure business logic (no React)
├── types.ts        # Local types (separate from shared/)
└── index.ts        # Public API (REQUIRED)
```

**Small feature** → just `components/` + `index.ts`  
**Large feature** → add `hooks/`, `stores/`, `api/`, `services/` as needed

---

## 4. Naming Conventions

| Target | Rule | Example |
|--------|------|---------|
| Folders | `kebab-case` | `file-tree/`, `ai-sidebar/` |
| Components | `PascalCase.tsx` | `FileTreePanel.tsx` |
| Hooks | `useCamelCase.ts` | `useFileSelection.ts` |
| Utils | `camelCase.ts` | `formatPath.ts` |
| Constants | `UPPER_SNAKE_CASE` | `IPC_CHANNELS.ts` |
| Barrel | `index.ts` | Required for every feature |

---

## 5. Anti-Patterns

| Don't | Why |
|-------|-----|
| Generic UI inside feature (`features/editor/Button.tsx`) | Will be duplicated across features |
| `lib/` importing `features/` | Breaks unidirectional flow |
| Direct feature internals import (`features/editor/stores/...`) | Breaks when internal structure changes |
| Nested `renderer/src/` folder | Path confusion, violates flat principle |

---

## 6. Feature Documentation

Each feature includes a `README.md`. See that document for implementation details.

### explorer/

> File tree sidebar: workspace management, real-time watching, drag-and-drop

```
features/explorer/
├── Explorer.tsx          # Main orchestrator
├── components/           # FileTree, FileNode, FolderSelector...
├── hooks/                # useOpenDirectory, useFileWatcher, useMoveFile
├── stores/               # workspaceStore, dragStore
├── utils/                # surgicalUpdate (efficient array update)
└── README.md             # Detailed documentation
```

**Key features:**
- Open folder via native dialog
- Virtualized file tree (react-arborist)
- Real-time file change detection (chokidar + EventDam)
- Drag-and-drop file move

👉 **Implementation details**: [explorer/README.md](../src/renderer/features/explorer/README.md)
