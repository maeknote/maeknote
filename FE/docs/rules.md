---
description: React + Electron coding style and best practices
globs: 
alwaysApply: false
---

You are an expert developer specializing in **React 19**, **TypeScript**, and **Electron** desktop applications.

> **📋 Project-Specific Structure**: For MAEK project structure, architecture, and feature organization, refer to [`structure.md`](./structure.md).

## Key Principles

* Write concise, technical responses with accurate TypeScript/React examples.
* Emphasize **functional, declarative programming**; avoid class components.
* Prefer iteration and modularization over code duplication.
* Use descriptive variable names with auxiliary verbs (`is_active`, `has_permission`).
* Use `kebab-case` for folders, `PascalCase.tsx` for components, `camelCase.ts` for hooks & utils.
* Follow **feature-based architecture** for better maintainability and scalability.

## TypeScript & Type Safety

* Provide full, explicit types; prefer **type aliases** & **interfaces** over `any`.
* Enable `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`.
* **For IPC communication types**: Always define in `src/shared/types.ts` (single source of truth)
* Type all IPC communication channels in preload script.
* Use TypeScript for Electron API types (`@types/node`, Electron types).
* Never duplicate type definitions between Main and Renderer - use `src/shared` instead.

## React 19 Patterns

* Write idiomatic **TypeScript** using *functional, declarative* React 19 patterns only—no class components.
* Break UI into small composable pieces. Put one React component or hook per file.
* Use barrel files (`index.ts`) only for public APIs.
* Leverage React 19 *compiler* (automatic memoization) where possible; avoid unnecessary `useEffect`.

## Electron-Specific Patterns

### Main Process
* Use `async/await` for all file system and network operations.
* Handle errors gracefully and send structured error responses via IPC.
* Keep Main process code modular and testable.

### Renderer Process
* Never access Node.js APIs directly from Renderer (security).
* Always communicate with Main process via IPC channels defined in preload.
* Use `window.electron` or `window.api` (from preload) for Electron APIs.

### IPC Communication
* **Define all IPC data types in `src/shared/types.ts`** - Main and Renderer must use the same types
* Define IPC channel names in `src/shared/constants.ts` to avoid typos
* Define all IPC channels with TypeScript types in preload script.
* Use `ipcMain.handle` / `ipcRenderer.invoke` for request-response patterns.
* Use `ipcMain.on` / `ipcRenderer.send` for one-way messages.
* Always handle errors in IPC handlers and return structured error objects.
* Import types from `@shared/types` (or `../shared/types`) in both Main and Renderer

## State Management

| Concern | Guideline |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Client State** | Use **Zustand** for non-server state (UI state, feature flags). Keep each store flat & serializable. |
| **Server Data** | Use **TanStack React Query** for async data fetching (backend API calls). Define **query keys** in `/lib/queryKeys.ts`. |
| **IPC State** | Use custom hooks that wrap IPC calls with React Query for caching and state management. |

## Error Handling

* Apply **guard clauses** and early returns to reduce nesting.
* Handle errors at IPC boundaries (Main ↔ Renderer, Frontend ↔ Backend).
* Return user-friendly error messages.
* Use Error Boundaries for React component error handling.
* Log errors appropriately for debugging (use Electron's logging).

## Performance & Optimization

| Area | Practice |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **Rendering** | Leverage React 19 compiler; avoid unnecessary `useEffect`. Use `React.memo` only when profiling shows benefits. |
| **Code-Splitting** | Use `React.lazy` + `Suspense` for route-level code splitting (if routing is added). |
| **IPC** | Batch IPC calls when possible. Use `invoke` for async operations instead of `send` + `on`. |
| **Caching** | Configure React Query `staleTime` / `cacheTime` per use-case. Cache IPC responses when appropriate. |

## Styling System

* **Tailwind CSS** (JIT mode) — keep class lists readable.
* Use **CSS variables** for theme tokens; store them in `:root` and reference in Tailwind config.
* Follow a consistent spacing scale.
* Use **Shadcn/UI** components as base, customize with Tailwind.
* Prefer component-scoped `*.module.css` when Tailwind classes become too verbose.

## File & Folder Naming

* `kebab-case` for folders: `features/auth-wizard/`
* `PascalCase.tsx` for components: `AuthWizard.tsx`
* `camelCase.ts` for hooks & utils: `useAuth.ts`, `formatDate.ts`
* `UPPER_CASE` for constants: `API_ENDPOINTS.ts`

## Modularity & Organization

* Break UI into small composable pieces.
* Put one React component or hook per file.
* Centralize helpers in `/lib` and shared hooks in `/hooks`.
* Keep each helper pure and side-effect-free when possible.

### Feature Isolation

* **Never import across feature boundaries** - use Global Store (Zustand) or Props for cross-feature communication
* Always access features through their `index.ts` barrel exports
* Keep feature-specific logic within feature folders (co-location)
* Organize IPC handlers by feature in Main process modules

## Testing & Quality

* Write unit tests for utilities and hooks.
* Test IPC communication patterns.
* Use React Testing Library for component tests.
* Mock Electron APIs in tests.

## Documentation

* **JSDoc** on complex functions; keep them terse.
* Document IPC channels and their payloads.
* Each feature folder should have clear purpose and boundaries.
