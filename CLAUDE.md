# MAEK-NOTE

AI-Native Context Engine - A desktop-only, local-first productivity tool combining local file management with AI-powered reasoning.

## Tech Stack

- **Runtime**: Electron 39 + React 19 + TypeScript 5.9 + Vite
- **State**: Zustand (client) + TanStack Query (server)
- **Styling**: Tailwind CSS + Shadcn/UI
- **LLM Providers**: Anthropic, OpenAI, Groq, Cohere, Mistral, Google (BYOK)

## Project Structure

```
maek-note/
├── AGENTS.md                # Documentation navigation guide
├── ARCHITECTURE.md          # System architecture overview
├── src/                     # Source code
│   ├── main/                # Electron main process
│   │   ├── ai/              # LLM integration (chat handler, SQLite DB, provider registry)
│   │   ├── fs/              # File system operations
│   │   └── maek/            # .maek folder management
│   ├── preload/             # IPC bridge (security layer)
│   ├── shared/              # Types, constants, AI model definitions
│   └── renderer/            # React UI
│       ├── shared/          # Design system & shared components
│       │   ├── design/      # Design tokens (colors, typography, effects)
│       │   └── components/  # Shared UI components (Button, Toast, etc.)
│       ├── features/        # Feature modules
│       │   ├── editor/      # Tiptap text editor + tab system
│       │   ├── explorer/    # File tree sidebar + context menu
│       │   ├── settings/    # App settings modal + workspace management
│       │   └── chat/        # AI chat panel
│       └── layouts/         # MainLayout (3-column resizable)
├── design-dashboard/        # Dev tool: design system inspector
├── dev-dashboard/           # Dev tool: raw data inspector
└── docs/                    # Documentation
    ├── FRONTEND.md          # Frontend conventions
    ├── DESIGN.md            # UI design system
    ├── DATABASE.md          # SQLite database schema
    ├── QUALITY_SCORE.md     # Quality metrics
    ├── design-docs/         # Design decisions
    ├── exec-plans/          # Execution plans
    ├── features/            # Feature documentation
    ├── product-specs/       # Product specifications
    └── references/          # External references
```

## Development Commands

```bash
npm install          # Install dependencies
npm run dev          # Start development with HMR
npm run build        # Build for current platform
npm run typecheck    # TypeScript type checking
npm run lint         # ESLint
npm run format       # Prettier formatting
```

## Architecture Patterns

### IPC Communication
All Electron IPC communication flows through:
1. **Types**: Define in `src/shared/types.ts`
2. **Channels**: Define in `src/shared/constants.ts`
3. **Main handlers**: Implement in `src/main/index.ts`
4. **Preload bridge**: Expose via `src/preload/index.ts`

### Feature-Based Architecture
```
features/<feature>/
├── components/      # UI components
├── hooks/           # Custom hooks
├── stores/          # Zustand stores
├── extensions/      # Tiptap extensions (editor feature)
├── utils/           # Feature-specific utilities
├── styles/          # Feature-specific CSS
└── index.ts         # Public API (barrel export)
```

Import features through barrel files only: `import { Explorer } from '@/features/explorer'`

### State Management
| Type | Tool | Use Case |
|------|------|----------|
| Client UI | Zustand | Layout state, local UI |
| Server Data | TanStack Query | API responses |
| Session | electron-store | Workspace path persistence |

## Naming Conventions

- Folders: `kebab-case`
- Components: `PascalCase.tsx`
- Hooks/utils: `camelCase.ts`
- Constants: `UPPER_SNAKE_CASE`

## Key Files

| File | Purpose |
|------|---------|
| `src/main/index.ts` | Electron main process, IPC handlers |
| `src/preload/index.ts` | Security bridge, API exposure |
| `src/preload/index.d.ts` | MaekAPI interface type declarations |
| `src/shared/types.ts` | IPC communication types |
| `src/shared/constants.ts` | IPC channel name constants |
| `src/main/ai/chatHandler.ts` | LLM streaming chat handler |
| `src/main/ai/db.ts` | SQLite database operations (sessions, messages) |
| `src/main/ai/registry.ts` | AI provider/model registry |
| `src/shared/ai-models.ts` | AI provider & model definitions (types + constants) |
| `src/main/fs/fileSystem.ts` | Directory scanning |
| `src/main/maek/maekManager.ts` | .maek folder initialization, config management, and tab session persistence |
| `src/renderer/layouts/MainLayout.tsx` | 3-column layout |
| `src/renderer/shared/design/index.ts` | Design system tokens export |
| `src/renderer/shared/components/index.ts` | Shared UI components export |

## UI Component Rules

> **CRITICAL**: Before creating any new UI component, you must first check the existing components.

### Before Creating Any UI Component

1. **Check existing components first**: Review `src/renderer/shared/components/index.ts` for existing components before adding a new one.
2. **Follow the design guide**: Consult `docs/DESIGN.md` for styling rules and patterns.
3. **Use shared CSS effect classes**: Reuse classes from `src/renderer/shared/design/css/effects.css` for visual effects.

## Documentation

See [AGENTS.md](./AGENTS.md) for full documentation navigation.

| Document | Description |
|----------|-------------|
| `AGENTS.md` | Documentation map and navigation guide |
| `ARCHITECTURE.md` | System architecture and data flows |
| `docs/DATABASE.md` | SQLite database schema (chat sessions, messages) |
| `docs/FRONTEND.md` | Frontend coding standards and conventions |
| `docs/DESIGN.md` | UI/styling guidelines |
| `docs/features/editor.md` | Editor feature documentation |
| `docs/features/explorer.md` | Explorer feature documentation |
| `docs/features/settings.md` | Settings feature documentation |
| `docs/features/chat.md` | Chat feature documentation |
