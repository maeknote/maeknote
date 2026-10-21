# MAEK-NOTE

AI-Native Context Engine - A desktop-only, local-first productivity tool combining local file management with AI-powered reasoning.

## Tech Stack

- **Runtime**: Electron 39 + React 19 + TypeScript 5.9 + Vite
- **State**: Zustand (client) + TanStack Query (server)
- **Styling**: Tailwind CSS + Shadcn/UI
- **LLM Providers**: Anthropic, OpenAI, Google (BYOK)

## Project Structure

```
maeknote-app/
├── AGENTS.md                # Project instructions & documentation map
├── ARCHITECTURE.md          # System architecture overview
├── src/                     # Source code
│   ├── main/                # Electron main process
│   │   ├── ai/              # LLM integration (chat handler, SQLite DB, provider registry)
│   │   ├── fs/              # File system operations
│   │   ├── preview/         # Preview source resolution and renderer strategy selection
│   │   ├── maek/            # .maek folder management
│   │   └── terminal/        # PTY manager (node-pty lifecycle, data batching)
│   ├── preload/             # IPC bridge (security layer)
│   ├── shared/              # IPC types/constants + shared AI catalog
│   └── renderer/            # React UI
│       ├── shared/          # Design system & shared components
│       │   ├── design/      # Design tokens (colors, typography, effects)
│       │   └── components/  # Shared UI components (Button, Toast, etc.)
│       ├── features/        # Feature modules
│       │   ├── editor/      # Tiptap editor, preview tabs, math, frontmatter
│       │   ├── explorer/    # File tree sidebar + context menu
│       │   ├── settings/    # App settings modal + workspace management
│       │   ├── chat/        # AI chat panel + right panel container
│       │   ├── terminal/    # Embedded terminal (xterm.js + PTY)
│       │   ├── database/    # Notion-style database views (table, kanban, calendar, timeline)
│       │   ├── search/      # Fuse.js-based fuzzy file search + recency ranking utilities
│       │   ├── onboarding/  # First-launch onboarding modal
│       │   └── updater/     # Auto-update banner + state hydration
│       └── layouts/         # MainLayout (3-column resizable)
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
npm run test:watch-plan  # File watcher policy regression test
npm run test:custom-pages  # HTML page runtime contract tests
npm run ai:catalog:validate  # Validate shared AI catalog invariants
npm run release:build:mac  # Local mac release build (no publish)
npm run release:publish    # Upload release assets to maeknote-release
```

## Commit Convention

> Full guide: [docs/COMMIT_CONVENTION.md](./docs/COMMIT_CONVENTION.md) | Config: [.commitconventionrc](./.commitconventionrc)

Format: `<type>(<scope>): <subject>` — scope is optional.

| Type | Purpose |
|------|---------|
| `feat` | New feature or capability |
| `enhance` | Improve existing feature |
| `fix` | Bug fix |
| `refactor` | Code restructuring, no behavior change |
| `style` | CSS / visual-only changes |
| `docs` | Documentation only |
| `chore` | Maintenance, config, dependencies, cleanup |
| `build` | Build system / packaging changes |

**Scopes**: `editor`, `explorer`, `chat`, `terminal`, `settings`, `main`, `preload`, `shared`, `ipc`, `ai`, `fs`, `maek`, `design`, `components`, `layout`, `deps`

**Rules**: max 72 chars, lowercase, imperative, no period, English only. Omit scope for multi-domain changes.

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
| `src/main/ai/smokeTest.ts` | Provider/model smoke-test execution |
| `src/shared/ai-models.ts` | Stable AI catalog compatibility exports |
| `src/shared/ai/catalog.ts` | Shared provider/model catalog source of truth |
| `src/main/fs/fileSystem.ts` | Directory scanning |
| `src/main/fs/watchPolicy.ts` | Large-workspace watch mode and focused root selection |
| `src/main/fs/watchService/index.ts` | Utility-process file watcher session orchestration |
| `src/main/workers/fileWatcherWorker.ts` | Chokidar worker process for file change events |
| `src/main/preview/previewResolver.ts` | Preview source resolution (format -> renderer strategy + byte payload) |
| `src/main/preview/customPages/host.ts` | HTML page runtime: per-page origins, mounts, page save API, first-save permission |
| `src/main/maek/maekManager.ts` | .maek folder initialization, config management, and tab session persistence |
| `src/main/maek/databaseDb.ts` | SQLite operations for database feature (`.maek/database.sqlite`) |
| `src/main/maek/databaseHandlers.ts` | IPC handlers for `database:*` channels |
| `src/main/maek/databaseSync.ts` | Disk ↔ SQLite reconciliation for database rows (mtime-based) |
| `src/main/onboarding/guideSeeder.ts` | Bundled first-workspace guide copy and sample database registration |
| `src/main/fs/eventDam.ts` | File watcher event batching, debouncing, and deduplication |
| `src/main/terminal/ptyManager.ts` | PTY lifecycle management via node-pty (spawn, I/O batching, cleanup) |
| `src/renderer/features/explorer/WorkspaceStartupGate.tsx` | First-launch workspace bootstrap and restore gate |
| `src/renderer/layouts/MainLayout.tsx` | Flat 3-column shell with px-resizable side panels |
| `src/renderer/shared/design/index.ts` | Design system tokens export |
| `src/renderer/shared/components/index.ts` | Shared UI components export |

## UI Component Rules

> **CRITICAL**: Before creating any new UI component, you must first check the existing components.

### English-Only UI Text

> **MANDATORY**: All user-facing text MUST be written in English. This includes toast messages, labels, placeholders, tooltips, error messages, confirmation dialogs, button text, and code comments. Never use Korean or any other non-English language in UI strings or error messages.

### Before Creating Any UI Component

1. **Check existing components first**: Review `src/renderer/shared/components/index.ts` for existing components before adding a new one.
2. **Follow the design guide**: Consult `docs/DESIGN.md` for styling rules and patterns.
3. **Use shared CSS effect classes**: Reuse classes from `src/renderer/shared/design/css/effects.css` for visual effects.

## Documentation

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
| [docs/RELEASE.md](./docs/RELEASE.md) | Release procedure, auto-update mechanism, CI workflow |

### Feature Documentation

| Feature | Document | Description |
|---------|----------|-------------|
| Editor | [docs/features/editor.md](./docs/features/editor.md) | Tiptap editor, preview tabs, math, frontmatter |
| HTML Preview | [docs/features/html-preview.md](./docs/features/html-preview.md) | Interactive HTML preview runtime with per-page origins and file saving |
| Explorer | [docs/features/explorer.md](./docs/features/explorer.md) | Workspace bootstrap, file tree sidebar, drag and drop |
| Settings | [docs/features/settings.md](./docs/features/settings.md) | App settings, AI provider keys, model catalog management |
| Chat | [docs/features/chat.md](./docs/features/chat.md) | AI chat panel, file-aware context, apply-to-file flow |
| Terminal | [docs/features/terminal.md](./docs/features/terminal.md) | Embedded PTY terminal with xterm.js, portal-based keep-alive across panel toggles |
| Database | [docs/features/database.md](./docs/features/database.md) | Notion-style database views (table, kanban, calendar, timeline) backed by SQLite index |
| Meeting Notes | [docs/features/meeting-notes.md](./docs/features/meeting-notes.md) | Optional local transcription extension with strict folder isolation and thin app wiring |
| Onboarding | [docs/features/onboarding.md](./docs/features/onboarding.md) | First-launch onboarding modal walkthrough |
| Updater | [docs/features/updater.md](./docs/features/updater.md) | Auto-update banner and main-process update state |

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

## Common Workflows

**Adding a new IPC channel:**
1. Define types in `src/shared/types.ts`
2. Add channel name to `src/shared/constants.ts`
3. Implement handler in `src/main/index.ts`
4. Expose via `src/preload/index.ts`

**Adding a new feature:**
1. Create folder `src/renderer/features/<feature-name>/`
2. Add `index.ts` barrel export
3. Document in `docs/features/<feature-name>.md`

## Core Beliefs

See [docs/design-docs/core-beliefs.md](./docs/design-docs/core-beliefs.md) for operating principles.

**Key Principles:**
- **Stateless Mindset**: Do not rely on context from previous conversations
- **Code First Review**: Read adjacent files before writing code to understand existing style
- **Type Safety**: Focus on logic, architecture, and type safety
