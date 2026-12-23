# Frontend Guide

How the renderer (`src/renderer/`) is organized, and the conventions that code in it follows.

**Stack:** React 19, TypeScript, Vite, Zustand, Tailwind CSS, Radix primitives, Tiptap (ProseMirror).

## Structure

```
src/renderer/
├── main.tsx          mounts React
├── app/App.tsx       providers, layout, modals
├── layouts/          MainLayout: sidebar and document area
├── context/          layout widths
├── features/         one folder per feature
├── shared/           components, hooks, CSS and stores used by two or more features
├── lib/              path and class name helpers, without React
└── polyfills/        loaded before React
```

A feature keeps its own `components/`, `hooks/`, `stores/`, `services/` (logic without React), `utils/`
and `types.ts`. Add a folder when there is something to put in it.

## Rules

- **Keep things where they are used.** Start inside the feature. Move code to `shared/` or `lib/` when a
  second feature needs it.
- **Dependencies point one way:** `layouts` and `app` use `features`; `features` use `shared` and `lib`.
  Nothing in `shared/` or `lib/` imports a feature.
- **Use another feature through its `index.ts`.** Import the file itself when you only need a store or a
  utility and the index would bring the feature's interface along.
- **No import cycles.** `tests/unit/import-cycles.test.mjs` fails when files import each other in a
  circle.
- **Look before you build.** Check `src/renderer/shared/components/index.ts` before writing a component,
  and [DESIGN.md](./DESIGN.md) before styling one.

| Name                   | Convention         | Example          |
| ---------------------- | ------------------ | ---------------- |
| Folders                | `kebab-case`       | `slash-menu/`    |
| Components             | `PascalCase.tsx`   | `FileNode.tsx`   |
| Hooks, stores, helpers | `camelCase.ts`     | `useMoveFile.ts` |
| Constants              | `UPPER_SNAKE_CASE` | `IPC_CHANNELS`   |

Path aliases: `@renderer/*` is `src/renderer/*`, `@shared/*` is `src/shared/*`.

## React

- Function components. The one class is `ViewErrorBoundary`, because React has no other way to catch
  render errors.
- An effect synchronizes with something outside React. Values that follow from props or state are
  computed while rendering.
- Restore scroll positions, selections and sizes in `useLayoutEffect`. In `useEffect` the old state is
  painted for a frame first.
- Add `memo` and `useMemo` when a measurement shows the need. `npm run perf:resize` measures the
  expensive views.

## State

- Zustand stores hold state that several components share. Read through a selector, so a component
  renders only when its part changes.
- Keep stores flat. Work that spans several stores (saving, moving files) belongs in a service.
- The main process owns settings and workspace metadata. A store holds a copy and reports changes
  through `window.api`.

## Talking to the main process

The renderer has no Node access. Everything goes through `window.api`. To add a request:

1. Define the request and result in `src/shared/types/<feature>.ts`.
2. Add the channel name to `src/shared/constants.ts`.
3. Write the handler in `src/main/ipc/<feature>.ts`, using the registrar that is passed in.
4. Add the channel to `src/main/security/ipcPolicy.ts` with the paths it may touch. A channel without a
   policy is refused.
5. Add the method to `src/preload/api.ts`. The type of `window.api` follows from it.

Conventions:

- `invoke`/`handle` for requests, `send`/`on` for frequent one-way messages. `sendSync` blocks the
  interface, so it is limited to reads that must finish within the current event (pasting files).
- Handlers return `{ success: true, … }` or `{ success: false, error }`. Errors a user can see are in
  English and say what to do.
- Never pass a path from the renderer to the file system unchecked. See
  [Renderer file authority](./design-docs/renderer-file-authority.md).

## Pointer drags

A drag that can cross an HTML page sets `data-resize-dragging` on its handle while it is active. Page
frames run in their own process and take the mouse, and `setPointerCapture` does not stop that.
`global.css` turns off pointer events of frames while the attribute is present.

## Tests

[tests/README.md](../tests/README.md) explains the two kinds of tests and how to write one. Drags across
HTML pages need mouse events sent through the DevTools protocol (see `tests/ui/split-resize.mjs`).
`webContents.sendInputEvent` skips the routing into frames and passes even when the drag is broken.
