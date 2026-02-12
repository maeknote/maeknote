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
│           ├── shared/      # Design system & shared components
│           │   ├── design/    # Design tokens (colors, typography, effects)
│           │   └── components/# Shared UI components (Button, Toast, etc.)
│           ├── features/    # Feature modules (see FE/docs/STRUCTURE.md for details)
│           │   ├── editor/    # Tiptap text editor + tab system
│           │   └── explorer/  # File tree sidebar + context menu
│           └── layouts/     # MainLayout (3-column resizable)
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
| `FE/src/main/index.ts` | Electron main process, IPC handlers |
| `FE/src/preload/index.ts` | Security bridge, API exposure |
| `FE/src/preload/index.d.ts` | MaekAPI interface type declarations |
| `FE/src/shared/types.ts` | IPC communication types |
| `FE/src/shared/constants.ts` | IPC channel name constants |
| `FE/src/main/fs/fileSystem.ts` | Directory scanning |
| `FE/src/renderer/layouts/MainLayout.tsx` | 3-column layout |
| `FE/src/renderer/shared/design/index.ts` | Design system tokens export |
| `FE/src/renderer/shared/components/index.ts` | Shared UI components export |
| `FE/src/renderer/features/editor/README.md` | Editor feature documentation |
| `FE/src/renderer/features/explorer/README.md` | Explorer feature documentation |

## UI Component Rules

> **CRITICAL**: 새 UI 컴포넌트를 만들기 전에 반드시 기존 컴포넌트를 먼저 확인하라.

### Before Creating Any UI Component

1. **먼저 확인**: `FE/src/renderer/shared/components/index.ts` 에서 기존 컴포넌트 확인
2. **디자인 가이드 참조**: `FE/docs/DESIGN_GUIDE.md` 에서 스타일링 규칙 확인
3. **CSS 효과 클래스 사용**: `FE/src/renderer/shared/design/css/effects.css` 의 클래스 활용

## Documentation

- `docs/STRUCTURE.md` - System architecture and data flows
- `FE/docs/RULES.md` - Frontend coding standards
- `FE/docs/STRUCTURE.md` - Frontend organization (includes feature documentation)
- `FE/docs/DESIGN_GUIDE.md` - UI/styling guidelines
