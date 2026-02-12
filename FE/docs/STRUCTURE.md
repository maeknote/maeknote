# MAEK Frontend Structure Guide

> This document defines **how to organize and extend** the folder structure, not just list current folders.

---

## 1. Global Principles

- **Locality**: Everything for a feature lives in that feature's folder (UI, state, hooks, services, IPC wrappers).
- **Unidirectional Flow**: `shared` → `lib` → `features` → `layouts` → `app` → `main.tsx`. Never import backwards.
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
│   ├── types.ts              # - IPC interfaces, domain models
│   └── constants.ts          # - IPC channel names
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
    ├── assets/               # [Static] Images, fonts, icons (empty)
    │
    ├── shared/               # [Design System] Tokens & shared components
    │   ├── design/           # - Design tokens and CSS
    │   │   ├── tokens/       # - TypeScript: colors, typography, effects
    │   │   └── css/          # - CSS: variables, effects, global styles
    │   └── components/       # - Shared UI: Button, Header, Toast, etc.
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
        │   ├── components/   # - EditorPane, TabBar, Tab, TitleBar, Breadcrumb
        │   │   ├── bubble-toolbar/  # - BubbleToolbar, LinkInput
        │   │   ├── link-hover-menu/ # - LinkHoverMenu
        │   │   ├── slash-menu/      # - SlashMenu, SlashMenuItem
        │   │   └── table/           # - TableOverlay, grips, context menu
        │   ├── extensions/   # - Tiptap extensions (table, slash-command)
        │   ├── hooks/        # - useTabBridge, useTestFile
        │   ├── stores/       # - tabStore, tableStore
        │   ├── utils/        # - displayName, fileIcons
        │   ├── styles/       # - editor.css (Liquid Glass UI)
        │   ├── README.md     # - Feature documentation
        │   └── index.ts      # - Public API (barrel export)
        │
        ├── explorer/         # Left sidebar file explorer
        │   ├── components/   # - FileTree, FileNode, FolderSelector...
        │   │   └── context-menu/  # - ExplorerContextMenu (Liquid Glass)
        │   ├── hooks/        # - useOpenDirectory, useFileWatcher, useMoveFile,
        │   │                 #   useFileOperations, useExplorerShortcuts
        │   ├── stores/       # - workspaceStore, dragStore,
        │   │                 #   contextMenuStore, clipboardStore
        │   ├── utils/        # - surgicalUpdate
        │   ├── styles/       # - explorer.css (context menu styling)
        │   ├── README.md     # - Feature documentation
        │   └── index.ts      # - Public API
        │
        ├── settings/         # Application settings modal
        │   ├── components/   # - SettingsModal, pages (General, Intelligence, Data, About)
        │   ├── hooks/        # - useApiKeys, useInitializeSettings
        │   ├── stores/       # - settingsStore (modal state, API keys, app settings)
        │   ├── types.ts      # - SettingsPage, AppSettings, KeyColor, ModelConfig
        │   ├── README.md     # - Feature documentation
        │   └── index.ts      # - Public API
        │
        └── ai-sidebar/       # Right gutter AI panel (planned)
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

### editor/

> Tiptap-based text editor with tab system, rich text formatting, and slash commands

```
features/editor/
├── Editor.tsx             # Main orchestrator
├── components/            # EditorPane, TabBar, Tab, TitleBar, Breadcrumb,
│   │                      # NewNoteMenu, FilePicker
│   ├── bubble-toolbar/    # BubbleToolbar, LinkInput
│   ├── link-hover-menu/   # LinkHoverMenu
│   ├── slash-menu/        # SlashMenu, SlashMenuItem
│   └── table/             # TableOverlay, grips, context menu, add buttons
├── extensions/            # Tiptap extensions
│   ├── table/             # MaekTable, tableCommands
│   └── slash-command/     # SlashCommand, slashCommandItems
├── hooks/                 # useTabBridge, useTestFile
├── stores/                # tabStore, tableStore
├── utils/                 # displayName, fileIcons
├── styles/                # editor.css
└── README.md              # Detailed documentation
```

**Key features:**
- Multi-tab editing (preview/pinned tabs with drag-drop reordering)
- Rich text: headings, bold, italic, strikethrough, code, links
- Tables with grip handles, add/delete row/column, context menu
- Syntax-highlighted code blocks (VS Code Dark+ theme)
- Task lists (checklists) with nested support
- Slash command palette (/) for inserting blocks
- Bubble toolbar on text selection + link hover menu
- Markdown serialization (tiptap-markdown)
- Dirty detection (content vs. savedContent comparison)

👉 **Implementation details**: [editor/README.md](../src/renderer/features/editor/README.md)

### explorer/

> File tree sidebar: workspace management, real-time watching, drag-and-drop, context menu

```
features/explorer/
├── Explorer.tsx            # Main orchestrator
├── components/             # FileTree, FileNode, FolderSelector...
│   └── context-menu/       # ExplorerContextMenu (Liquid Glass)
├── hooks/                  # useOpenDirectory, useFileWatcher, useMoveFile,
│                           # useFileOperations, useExplorerShortcuts
├── stores/                 # workspaceStore, dragStore,
│                           # contextMenuStore, clipboardStore
├── utils/                  # surgicalUpdate (efficient array update)
├── styles/                 # explorer.css (context menu styling)
└── README.md               # Detailed documentation
```

**Key features:**
- Open folder via native dialog
- Virtualized file tree (react-arborist)
- Real-time file change detection (chokidar + EventDam)
- Drag-and-drop file move
- Right-click context menu (copy, paste, rename, delete, new file/folder)
- Keyboard shortcuts (⌘C, ⌘V, Enter, ⌘⌫)
- Inline rename with smart filename selection

👉 **Implementation details**: [explorer/README.md](../src/renderer/features/explorer/README.md)

### settings/

> Application settings modal with persistent configuration

```
features/settings/
├── components/            # SettingsModal, SettingsSidebar, page components
│   ├── GeneralPage.tsx    # Appearance, editor settings, keybindings
│   ├── IntelligencePage.tsx # API keys, model management
│   ├── DataPage.tsx       # Workspace folder management
│   ├── AboutPage.tsx      # App info and links
│   └── ApiKeyInput.tsx    # Per-provider API key input
├── hooks/                 # useApiKeys, useInitializeSettings
├── stores/                # settingsStore (modal, API keys, app settings)
├── types.ts               # AppSettings, KeyColor, SettingsPage, ModelConfig
└── README.md              # Detailed documentation
```

**Key features:**
- 4-page navigation: General, Intelligence, Data, About
- App settings persistence via electron-store
- Dynamic key color customization (6 accent colors)
- LLM API key management for 6 providers
- Model enable/disable and default model selection
- Workspace folder management with `.maek` initialization
- Keybindings reference (read-only)

👉 **Implementation details**: [settings/README.md](../src/renderer/features/settings/README.md)
