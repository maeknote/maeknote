# Project MAEK: The AI-Native Context Engine

> **Last Updated:** 2026-01-18 15:47:05

## 1. Project Overview (Manifesto)
**MAEK** is a desktop-only, local-first productivity tool designed to create context from chaos.

## 2. Tech Stack Overview

### Frontend (`FE/`)
- **Runtime:** Electron (Main + Renderer)
- **Framework:** React 19 (Vite) + TypeScript
- **State:** Zustand (Client), TanStack Query (Server/Async)
- **Styling:** Tailwind CSS + Shadcn/UI

### Backend (`BE/`)
- **Runtime:** Python 3.12+ (Spawned by Electron as a subprocess)
- **Framework:** FastAPI
- **Role:** Handles heavy AI processing, file system operations, and RAG logic.

---

## 3. Documentation Map (Context Loading)
**CRITICAL:** Before starting work, **always read** the detailed rule files below that correspond to the area you're working on.

| Domain | Reference File Path | Description |
| :--- | :--- | :--- |
| **Frontend** | `@FE/docs/RULES.md` | Electron IPC patterns, React component structure, UI guidelines |
| **Backend** | `@BE/docs/RULES.md` | FastAPI route definitions, Pydantic modeling, Python service layer |
| **Architecture** | `@docs/STRUCTURE.md` | **System Topology**, FE<->BE Communication (HTTP/IPC), Data Flow |

> ※ If specific reference files are missing, search for common conventions in the `agent_docs/` folder.

---

## 4. Key Behaviors & Constraints

1. **Stateless Mindset:** Do not rely on context from previous conversations. Treat every session as a fresh start based on these rules.
2. **Review First:** Before writing code, read adjacent files to match the existing coding style (naming conventions, folder structure).
4. **No Linter Role:** Focus on **logic, architecture, and type safety**. Do not waste tokens on trivial formatting issues (prettier handles that).