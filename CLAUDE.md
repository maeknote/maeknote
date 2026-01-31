# MAEK-NOTE

AI-Native Context Engine - A desktop-only, local-first productivity tool combining local file management with AI-powered reasoning.

## Tech Stack

- **Frontend**: Electron 39 + React 19 + TypeScript 5.9 + Vite
- **Backend**: Python 3.12+ + FastAPI + Pydantic AI
- **State**: Zustand (client) + TanStack Query (server)
- **Styling**: Tailwind CSS + Shadcn/UI
- **LLM Providers**: Anthropic, OpenAI, Groq, Cohere, Mistral, Google

## Project Structure

```
maek-note/
├── FE/                      # Frontend (Electron + React)
│   └── src/
│       ├── main/            # Electron main process, IPC handlers
│       ├── preload/         # IPC bridge (security layer)
│       ├── shared/          # Types and constants for IPC
│       └── renderer/        # React UI
│           ├── features/    # Feature modules (see FE/docs/STRUCTURE.md for details)
│           │   └── explorer/  # File tree sidebar
│           ├── layouts/     # MainLayout (3-column resizable)
│           └── components/  # Shared UI components
├── BE/                      # Backend (FastAPI)
│   └── main.py              # Server entry point
└── docs/                    # Architecture documentation
```

## Development Commands

### Frontend (run from FE/)
```bash
npm install          # Install dependencies
npm run dev          # Start development with HMR
npm run build        # Build for current platform
npm run typecheck    # TypeScript type checking
npm run lint         # ESLint
npm run format       # Prettier formatting
```

### Backend (run from BE/)
```bash
python -m venv venv && source venv/bin/activate
pip install -r requirements.txt
python main.py       # Run FastAPI dev server
```

## Architecture Patterns

### IPC Communication
All Electron IPC communication flows through:
1. **Types**: Define in `FE/src/shared/types.ts`
2. **Channels**: Define in `FE/src/shared/constants.ts`
3. **Main handlers**: Implement in `FE/src/main/index.ts`
4. **Preload bridge**: Expose via `FE/src/preload/index.ts`

### Feature-Based Architecture
```
features/<feature>/
├── components/      # UI components
├── hooks/           # Custom hooks
├── stores/          # Zustand stores
├── api/             # IPC wrappers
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
| `FE/src/main/index.ts` | Electron main process, IPC handlers |
| `FE/src/preload/index.ts` | Security bridge, API exposure |
| `FE/src/shared/types.ts` | IPC communication types |
| `FE/src/main/fs/fileSystem.ts` | Directory scanning |
| `FE/src/renderer/layouts/MainLayout.tsx` | 3-column layout |

## Documentation

- `docs/STRUCTURE.md` - System architecture and data flows
- `FE/docs/RULES.md` - Frontend coding standards
- `FE/docs/STRUCTURE.md` - Frontend organization (includes feature documentation)
- `FE/docs/DESIGN_GUIDE.md` - UI/styling guidelines
