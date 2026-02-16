# MAEK Documentation Map

> Entry point for AI agents and developers. Use this as a navigation guide to find the information you need.

---

## Project Overview

**MAEK** is an AI-Native Context Engine. A desktop-only, local-first productivity tool combining local file management with AI-powered reasoning.

| Technology | Stack |
|------------|-------|
| Runtime | Electron + React 19 + TypeScript + Vite |
| State Management | Zustand (client) + TanStack Query (server) |
| Styling | Tailwind CSS + Shadcn/UI |
| LLM | BYOK (Anthropic, OpenAI, Google, Groq, Mistral, Cohere) |

---

## Documentation Navigation

### System Architecture

| Document | Description |
|----------|-------------|
| [ARCHITECTURE.md](./ARCHITECTURE.md) | System topology, local architecture, data flows |
| [docs/DATABASE.md](./docs/DATABASE.md) | SQLite database schema (chat sessions, messages) |
| [docs/design-docs/](./docs/design-docs/) | Design decisions and rationale |

### Development Guides

| Document | Description |
|----------|-------------|
| [docs/FRONTEND.md](./docs/FRONTEND.md) | React 19 + Electron conventions, IPC patterns, state management |
| [docs/DESIGN.md](./docs/DESIGN.md) | UI design tokens, color palette, typography, effects |

### Feature Documentation

| Feature | Document | Description |
|---------|----------|-------------|
| Editor | [docs/features/editor.md](./docs/features/editor.md) | Tiptap text editor, tab system, slash commands |
| Explorer | [docs/features/explorer.md](./docs/features/explorer.md) | File tree sidebar, drag and drop, context menu |
| Settings | [docs/features/settings.md](./docs/features/settings.md) | App settings, API keys, workspace management |
| Chat | [docs/features/chat.md](./docs/features/chat.md) | AI chat panel, streaming, session history |

### Development Tools

| Tool | Description |
|------|-------------|
| [design-dashboard/](./design-dashboard/) | Design system inspector (colors, typography, effects, dark mode) |
| [dev-dashboard/](./dev-dashboard/) | Raw data inspector for electron-store and SQLite ([README](./dev-dashboard/README.md)) |

### Planning & Tracking

| Document | Description |
|----------|-------------|
| [docs/exec-plans/active/](./docs/exec-plans/active/) | In-progress work |
| [docs/exec-plans/completed/](./docs/exec-plans/completed/) | Completed work |
| [docs/exec-plans/tech-debt-tracker.md](./docs/exec-plans/tech-debt-tracker.md) | Technical debt tracking |
| [docs/QUALITY_SCORE.md](./docs/QUALITY_SCORE.md) | Domain-level quality metrics |

### Reference Materials

| Document | Description |
|----------|-------------|
| [docs/product-specs/](./docs/product-specs/) | Product specifications |
| [docs/references/](./docs/references/) | External library guides |

---

## Quick Reference

### Key Files

| File | Purpose |
|------|---------|
| `src/main/index.ts` | Electron main process, IPC handlers |
| `src/preload/index.ts` | Security bridge, API exposure |
| `src/shared/types.ts` | IPC communication types |
| `src/shared/constants.ts` | IPC channel name constants |
| `src/main/ai/chatHandler.ts` | LLM streaming chat handler |
| `src/main/ai/db.ts` | SQLite database operations (sessions, messages) |
| `src/main/ai/registry.ts` | AI provider/model registry |
| `src/shared/ai-models.ts` | AI provider & model definitions (types + constants) |
| `src/renderer/shared/design/index.ts` | Design system tokens export |
| `src/renderer/shared/components/index.ts` | Shared UI components export |

### Common Workflows

**Adding a new IPC channel:**
1. Define types in `src/shared/types.ts`
2. Add channel name to `src/shared/constants.ts`
3. Implement handler in `src/main/index.ts`
4. Expose via `src/preload/index.ts`

**Adding a new feature:**
1. Create folder `src/renderer/features/<feature-name>/`
2. Add `index.ts` barrel export
3. Document in `docs/features/<feature-name>.md`

---

## Core Beliefs

See [docs/design-docs/core-beliefs.md](./docs/design-docs/core-beliefs.md) for operating principles.

**Key Principles:**
- **Stateless Mindset**: Do not rely on context from previous conversations
- **Code First Review**: Read adjacent files before writing code to understand existing style
- **Type Safety**: Focus on logic, architecture, and type safety

---

## For Claude / AI Assistants

See [CLAUDE.md](./CLAUDE.md) for specific instructions when working on this codebase.
