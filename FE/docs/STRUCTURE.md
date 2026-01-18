---
description: MAEK Frontend project structure and architecture
globs: 
alwaysApply: false
---

# MAEK Frontend Project Structure

## Project Overview

The MAEK frontend is an **Electron** desktop application (macOS) built with **React 19** and **TypeScript**. It serves as the user interface for the MAEK Context Engine, handling local file operations, context management, and communication with the Python backend.

## Architecture Context

Refer to `@docs/STRUCTURE.md` for the complete system architecture. The frontend consists of:
1. **The Shell (Electron Main)**: Handles FS I/O, Local Indexing, and API Communication
2. **The Face (Renderer)**: React + Tiptap. Purely presentation

## Tech Stack

- **Runtime**: Electron (Main + Renderer processes)
- **Framework**: React 19 (Vite) + TypeScript
- **State Management**: Zustand (Client state), TanStack Query (Server/Async data)
- **Styling**: Tailwind CSS + Shadcn/UI
- **Editor**: Tiptap (Markdown + YAML Frontmatter)
- **Build Tool**: Electron Vite

## Feature-Based Architecture Principles

MAEK uses **Feature-Based Architecture** optimized for Electron to prevent spaghetti code and maintain security boundaries between Main and Renderer processes.

### The 3 Core Principles

1. **Vertical Slicing (수직 격리)**
   - Co-locate UI, state, hooks, and business logic within the same feature folder
   - Example: `features/editor/components/EditorToolbar.tsx` (O) vs `components/Button.tsx` (X)
   - Everything related to a feature lives together

2. **Barrel Export (배럴 파일)**
   - Always access features through `index.ts` exports
   - Hide internal implementation details (Encapsulation)
   - Prevents dependency tangling

3. **Functionalized IPC Bridge**
   - Organize IPC communication logic by feature (`ipc/editor`, `ipc/file-system`)
   - Keep IPC handlers feature-specific in Main process

## Folder Structure & Process Separation

```
src/
├── shared/                    # 🔴 [Process-Shared] Types & Constants
│   ├── types/                 # IPC communication data types (Main + Renderer both import)
│   │                           # ⚠️ CRITICAL: Single source of truth for cross-process types
│   │                           # ✅ ONLY types/interfaces/constants, NO logic/components
│   └── constants/             # IPC channel names
│
├── main/                      # 🟢 [Main Process] Node.js/Electron
│   ├── windows/               # Window creation/management
│   └── modules/               # Main Process modules
│       ├── file-system/       # File operations (read, write, watch), local indexing
│       │                       # Maintains .maek/structure.json and .maek/maek.vec
│       ├── native-db/         # SQLite, sqlite-vec operations
│       └── ipc-handlers/      # IPC event listeners (Main ↔ Renderer via IPC)
│                               # Spawns Python backend, handles HTTP communication
│
├── preload/                   # 🟡 [Bridge] Secure IPC bridge
│   └── ...                    # contextBridge exposure, type definitions
│                               # Main ↔ Renderer: IPC through Preload bridge
│
└── renderer/                  # 🔵 [Renderer Process] React UI
    ├── app/                   # Global setup (Provider, Router, Global Styles)
    │
    ├── components/            # [Visual Shared] Renderer-only shared resources
    │   ├── ui/                # Shadcn/UI components (buttons, modals, icons)
    │   │                       # Domain-agnostic design components
    │   └── icons/             # Custom icons
    │
    ├── lib/                   # [Utils] Global utilities (date formatting, class merging)
    │                           # Renderer-only shared utilities
    │
    └── features/              # 🚀 [Core Domain] Feature-based modules
        │                       # React components, user interactions, state (Zustand, TanStack Query)
        │
        ├── editor/            # [Feature 1] Tiptap editor for Markdown + YAML Frontmatter
        │   ├── components/    # Editor-specific UI components
        │   ├── extensions/    # Custom Tiptap extensions
        │   ├── hooks/         # Editor-specific hooks
        │   ├── stores/        # Editor state (Zustand)
        │   ├── api/           # IPC wrappers (Renderer → Main)
        │   └── ...            # Public API (Barrel Export via index.ts)
        │
        ├── explorer/          # [Feature 2] File tree - File management UI
        │   ├── components/    # FileRow, FolderNode, etc.
        │   ├── hooks/         # File tree hooks
        │   ├── stores/        # Explorer state (Zustand)
        │   ├── api/           # File system IPC wrappers
        │   └── ...
        │
        ├── ambient/           # [Feature 3] AI Chat & Gutter
        │   ├── components/    # ChatInput, MessageBubble, GutterPanel
        │   ├── hooks/         # Context retrieval, LLM streaming
        │   ├── stores/        # Chat state (Zustand)
        │   ├── api/           # Backend communication wrappers
        │   └── ...            # Chat interface, context display
        │
        └── settings/          # [Feature 4] Settings management
            ├── components/
            ├── stores/
            └── ...
```

**Communication:**
- **Main ↔ Renderer**: Electron IPC through Preload bridge (see [`RULES.md`](./RULES.md#ipc-communication))
- **Frontend ↔ Backend**: Main spawns Python FastAPI server, handles HTTP; Renderer requests via IPC → Main → HTTP

## Data Flow

### Indexing Flow (Sync Loop)
1. User saves a file
2. Main process extracts YAML + Content
3. Updates `.maek/structure.json` (relationships)
4. Updates `.maek/maek.vec` (embeddings)
5. All operations remain local

### Agent Flow (Execution Loop)
1. User asks question in Chat UI
2. Renderer → Main (IPC): Request context search
3. Main searches local `.maek/maek.vec` for relevant context
4. Main reads `structure.json` for structural context
5. Main → Backend (HTTP): Sends [Query + Context + API Key]
6. Backend processes and returns response
7. Main → Renderer (IPC): Returns structured response
8. Renderer displays result in UI

## Structure Guidelines

* Follow **feature-based architecture** with vertical slicing (co-locate UI, state, hooks, logic within feature folders)
* Each feature is self-contained with minimal cross-feature dependencies
* Always use barrel exports (`index.ts`) for feature public APIs
* Maintain clear separation between Main and Renderer processes
* Always define IPC data types in `src/shared/types/` (single source of truth)
* Keep renderer-only shared utilities in `renderer/lib/` and shared UI in `renderer/components/ui/`
* Keep process-shared types/constants in `src/shared/` (Main + Renderer both import)
* For development rules and coding practices, see [`RULES.md`](./RULES.md)
