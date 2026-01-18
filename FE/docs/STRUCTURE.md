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

## Process Separation

### Main Process (`src/main/`)
- File system operations (reading, writing, watching)
- Local indexing and vector search
- Spawning and communicating with Python backend (HTTP)
- Window management
- IPC handlers for renderer communication

### Renderer Process (`src/renderer/`)
- React UI components
- User interactions
- Editor (Tiptap) for Markdown + YAML Frontmatter
- Chat interface
- State management (Zustand, TanStack Query)

### Preload Script (`src/preload/`)
- Secure IPC bridge between Main and Renderer
- Exposes safe APIs to renderer via `contextBridge`
- Type definitions for IPC communication

## Communication Patterns

### Main ↔ Renderer (IPC)
- Main and Renderer communicate via Electron IPC through Preload bridge
- For IPC implementation details, see [`rules.md`](./rules.md#ipc-communication)

### Frontend ↔ Backend (HTTP)
- Electron Main process spawns Python FastAPI server as subprocess
- Communication via `localhost` HTTP endpoints
- Main process handles HTTP client; Renderer requests through IPC → Main → HTTP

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

## Folder Structure

```
src/
├── shared/                    # 🔴 [Process-Shared] Types & Constants (Main + Renderer)
│   ├── types/                 # IPC communication data types
│   └── constants/             # IPC channel names
│
├── main/                      # 🟢 [Process: Main] (Node.js/Electron)
│   ├── windows/               # Window creation/management
│   └── modules/               # Main Process 'Features'
│       ├── file-system/       # chokidar, fs operations
│       ├── native-db/         # SQLite, sqlite-vec operations
│       └── ipc-handlers/      # IPC event listeners
│
├── preload/                   # 🟡 [Bridge]
│   └── ...                    # contextBridge exposure & type definitions
│
└── renderer/                  # 🔵 [Process: Renderer] (React)
    ├── app/                   # Global setup (Provider, Router, Global Styles)
    │
    ├── components/            # [Shared UI] Domain-agnostic design components
    │   ├── ui/                # Shadcn/UI components
    │   └── icons/             # Custom icons
    │
    ├── lib/                   # [Utils] Global utilities
    │
    └── features/              # 🚀 [Core Domain] Feature-based modules
        │
        ├── editor/            # [Feature 1] Tiptap editor
        │   ├── components/
        │   ├── extensions/
        │   ├── hooks/
        │   ├── stores/
        │   ├── api/
        │   └── ...            # Public API (Barrel Export)
        │
        ├── explorer/          # [Feature 2] File tree
        │   ├── components/
        │   ├── hooks/
        │   ├── stores/
        │   ├── api/
        │   └── ...
        │
        ├── ambient/           # [Feature 3] AI Chat & Gutter
        │   ├── components/
        │   ├── hooks/
        │   ├── stores/
        │   ├── api/
        │   └── ...
        │
        └── settings/          # [Feature 4] Settings management
            ├── components/
            ├── stores/
            └── ...
```

## Key Responsibilities

The frontend handles:
- **File Management**: Watch, read, write Markdown files with YAML Frontmatter
- **Local Indexing**: Maintain `.maek/structure.json` and `.maek/maek.vec`
- **Editor**: Provide Tiptap-based editor for Markdown + YAML Frontmatter
- **Chat Interface**: UI for user queries, forwards to Main → Backend
- **Context Display**: Show retrieved context and agent responses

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

## Shared Code Strategy

### Understanding "Shared" in Electron Context

In Electron applications, there are **two distinct types of sharing**:

#### 1. Visual Shared (Within Renderer Process)

These are **renderer-only** shared resources:
- **`src/renderer/components`**: Shared UI components (buttons, modals, icons)
- **`src/renderer/lib`**: Shared utilities (date formatting, class merging)

These are domain-agnostic and can be used across features within the Renderer process.

#### 2. Process-Shared (Cross-Process Communication) ⚠️ **CRITICAL**

This is **the real shared folder** that prevents **Type Mismatch Hell**:

- **`src/shared`**: Types and constants used by **both Main and Renderer processes**
- Contains **only contracts** (types, constants), **no logic**

**Why it's essential:**
Main (Node.js) and Renderer (React) are separate processes, but they must communicate using the **same data types**. Without `src/shared`, you face:

- ❌ Main can't import types from Renderer (error)
- ❌ Renderer can't import types from Main (error)
- ❌ Type definitions duplicated → inconsistency → runtime errors

**Rules for `src/shared`:**
- ✅ **ONLY** TypeScript types, interfaces, and constants
- ✅ **NO** business logic, functions, or React components
- ✅ **NO** Node.js or browser-specific APIs
- ✅ Both Main and Renderer must import from here for IPC communication

## Structure Guidelines

* Follow **feature-based architecture** with vertical slicing (co-locate UI, state, hooks, logic)
* Each feature is self-contained with minimal cross-feature dependencies
* Maintain clear separation between Main and Renderer processes
* Always define IPC data types in `src/shared/types/` (single source of truth)
* Keep renderer-only shared utilities in `renderer/lib/` and shared UI in `renderer/components/ui/`
* Keep process-shared types/constants in `src/shared/` (Main + Renderer both import)
* For development rules and coding practices, see [`rules.md`](./rules.md)
