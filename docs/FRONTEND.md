# Frontend Guide

> React 19 + Electron architecture, coding conventions, project structure

---

## 1. Tech Stack

| Layer | Technology |
|-------|------------|
| **Runtime** | Electron (Main + Renderer) |
| **Framework** | React 19 (Vite) + TypeScript 5.9 |
| **State Management** | Zustand (client), TanStack Query (server/async) |
| **Styling** | Tailwind CSS + Shadcn/UI |
| **Editor** | Tiptap (ProseMirror-based) |

---

## 2. Global Principles

- **Locality**: Everything a feature needs lives in its feature folder (UI, state, hooks, services, IPC wrappers)
- **Unidirectional Flow**: `shared` → `lib` → `features` → `layouts` → `app` → `main.tsx`. No reverse imports
- **Feature Isolation**: Use another feature through its `index.ts`. Import the file itself when you only need a store or a utility and the barrel would bring the feature's UI along
- **No Import Cycles**: Files never import each other in a circle (`tests/unit/import-cycles.test.mjs` checks this)
- **Promote on Reuse**: Start in feature folder. Only move to `components/` or `lib/` when needed by 2+ features
- **Flat Renderer**: No nested `src/` inside `renderer/`

---

## 3. Directory Structure

```
src/
├── main/                     # [Electron Main] Node.js process
│                             # - Window management, IPC handlers
│
├── preload/                  # [Bridge] Secure IPC bridge
│                             # - contextBridge API exposure
│                             # - IPC channel type definitions
│
├── shared/                   # [Shared] Main + Renderer common code
│   ├── types.ts              # - IPC interfaces, domain models
│   ├── constants.ts          # - IPC channel names
│                             # Note: Electron-free shared contracts and logic only
│
└── renderer/                 # [Renderer] React UI
    │
    ├── main.tsx              # Entry point (mounts React to DOM)
    ├── polyfills/            # Runtime compatibility shims loaded before React mounts
    │
    ├── app/                  # [App Core] Global configuration
    │   ├── App.tsx           # - Root component with providers
    │   ├── providers/        # - Theme, Auth, QueryClient providers
    │   └── router/           # - Routing logic (if needed)
    │
    ├── shared/               # [Design System] Tokens & shared components
    │   ├── design/           # - Design tokens and CSS
    │   │   ├── tokens/       # - TypeScript: colors, typography, effects
    │   │   └── css/          # - CSS: variables, effects, global styles
    │   └── components/       # - Shared UI: Button, Header, Toast, etc.
    │                         # Note: Only components used by 2+ features
    │
    ├── lib/                  # [Utils] Framework-agnostic helpers
    │   └── utils.ts          # - cn(), formatters, pure functions
    │                         # Note: No React, no feature imports
    │
    ├── layouts/              # [Layouts] Page-level templates
    │   └── MainLayout.tsx    # - Sidebar + document area layout
    │                         # Note: Structural shell, no business logic
    │
    └── features/             # [Features] Business logic domains
                              # Note: Each feature is self-contained
                              # Note: Internal structure is flexible
```

---

## 4. Feature Organization

Feature internal structure is **not fixed**. Add folders as needed:

```
features/<feature-name>/
├── components/     # Feature-specific UI
├── hooks/          # Feature-specific hooks (useXxx)
├── stores/         # Zustand stores
├── api/            # IPC/HTTP call wrappers
├── services/       # Pure business logic (no React)
├── types.ts        # Local types (separate from shared/)
└── index.ts        # Public API (required)
```

**Small features** → `components/` + `index.ts` only
**Large features** → Add `hooks/`, `stores/`, `api/`, `services/` as needed

---

## 5. TypeScript & Type Safety

- Provide complete and explicit types; prefer **type aliases** & **interfaces** over `any`
- Enable `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`
- **IPC communication types**: Always define in `src/shared/types/`, one file per feature (single source of truth)
- Type all IPC communication channels in preload scripts
- No duplicate type definitions between Main and Renderer - use `src/shared`

---

## 6. React 19 Patterns

- Write idiomatic TypeScript using only *functional, declarative* React 19 patterns—no class components
- Decompose UI into small, composable pieces. One React component or hook per file
- Keep barrel files (`index.ts`) to the feature's public API
- Leverage React 19 *compiler* (auto-memoization) where possible; avoid unnecessary `useEffect`

---

## 7. Electron IPC Patterns

### Main Process
- Use `async/await` for all file system and network operations
- Handle errors gracefully and send structured error responses via IPC
- Keep Main process code modular and testable

### Renderer Process
- Never access Node.js APIs directly from Renderer (security)
- Always communicate with Main process through IPC channels defined in preload
- Use the feature-specific `window.api` methods exposed by preload. Generic Electron IPC is not exposed.
- Put main handlers in `src/main/ipc/<feature>.ts` (the same name as the types file), register them through the verified registrar and add an explicit channel policy. See
  [Renderer File Authority](./design-docs/renderer-file-authority.md) for native selection and queued I/O rules.

### IPC Communication
- **Define all IPC data types in `src/shared/types/<feature>.ts`** - Main and Renderer use the same types
- Define IPC channel names in `src/shared/constants.ts` to avoid typos
- Define all IPC channels with TypeScript types in preload scripts
- Use `ipcMain.handle` / `ipcRenderer.invoke` for request-response patterns by default
- Use `ipcMain.on` / `ipcRenderer.send` for one-way messages (preferred for high-frequency fire-and-forget events)
- Use `ipcRenderer.sendSync` only for narrow, latency-sensitive reads that must finish inside the current event turn. The editor clipboard import probe is the current exception.
- Always handle errors in IPC handlers and return structured error objects

---

## 8. State Management

| Concern | Guidelines |
|---------|------------|
| **Client State** | Use **Zustand** for non-server state (UI state, feature flags). Keep each store flat & serializable |
| **Server Data** | Use **TanStack React Query** for async data fetching (backend API calls). Define **query keys** in `/lib/queryKeys.ts` |
| **IPC State** | Use custom hooks that wrap IPC calls with React Query for caching and state management |

---

## 9. Error Handling

- Apply **guard clauses** and early returns to reduce nesting
- Handle errors at IPC boundaries (Main <-> Renderer, Frontend <-> Backend)
- Return user-friendly error messages
- Use Error Boundaries for React component error handling
- Log errors appropriately for debugging (use Electron logging)

---

## 10. Performance

| Area | Practice |
|------|----------|
| **Rendering** | Leverage React 19 compiler; avoid unnecessary `useEffect`. Use `React.memo` only when profiling shows benefit |
| **Code Splitting** | Use `React.lazy` + `Suspense` for route-level code splitting (when routing is added) |
| **IPC** | Batch IPC calls when possible. Use `invoke` for async operations instead of `send` + `on` |
| **Caching** | Configure React Query `staleTime` / `cacheTime` per use case. Cache IPC responses when appropriate |

---

## 11. Naming Conventions

| Target | Convention | Example |
|--------|------------|---------|
| Folders | `kebab-case` | `file-tree/`, `ai-sidebar/` |
| Components | `PascalCase.tsx` | `FileTreePanel.tsx` |
| Hooks | `useCamelCase.ts` | `useFileSelection.ts` |
| Utils | `camelCase.ts` | `formatPath.ts` |
| Constants | `UPPER_SNAKE_CASE` | `IPC_CHANNELS.ts` |
| Barrels | `index.ts` | Required for all features |

---

## 12. Anti-Patterns

| Don't | Why |
|-------|-----|
| Generic UI in feature (`features/editor/Button.tsx`) | Duplicates across features |
| `lib/` importing `features/` | Breaks unidirectional flow |
| Direct feature internal imports (`features/editor/stores/...`) | Breaks when internal structure changes |
| Nested `renderer/src/` folder | Path confusion, violates flat principle |
| A pointer drag that can cross an HTML page without `data-resize-dragging` on its handle while active | Page iframes run out of process and take the mouse; `setPointerCapture` does not stop it. `global.css` turns off iframe pointer events while the attribute is present |

---

## 13. Documentation & Testing

- Use **JSDoc** for complex functions; keep it concise
- Document IPC channels and payloads
- Each feature folder should have clear purpose and boundaries
- Write unit tests for utilities and hooks
- Test IPC communication patterns
- Use React Testing Library for component tests
- Mock Electron APIs in tests
- Drive drags that cross HTML pages with CDP `Input.dispatchMouseEvent` (see `tests/ui/split-resize.mjs`); `webContents.sendInputEvent` skips iframe routing and passes with the bug

---

## Related Documents

- [docs/DESIGN.md](./DESIGN.md) - UI design system and styling guidelines
- [docs/features/](./features/) - Feature documentation
- [ARCHITECTURE.md](../ARCHITECTURE.md) - System architecture overview
