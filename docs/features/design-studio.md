# Design Studio

Development-only component gallery and UI experiment canvas. It uses the real
shared `Button`, `FloatingMenu`, `MenuItem`, `ConfirmDialog`, toast, tooltip and
`PanelIcon` components, with synthetic notes and command results.

## Open

Run `npm run dev`, then open the renderer development URL printed by Vite with
`?design-studio` appended (for example `http://localhost:5173/?design-studio`).
The entry is enabled only when `import.meta.env.DEV` is true. It is not a public
product menu or a production route.

The studio does not mount the workspace UI or call file/database mutation APIs.
Its light/dark switch changes the studio document theme only. Example input is
local React state and survives switching between Components and Experiments.

## Canvas

- Pan by dragging the background, Space + drag, middle button, touch, wheel,
  or arrow keys while the viewport is focused.
- Ctrl/Cmd + wheel zooms around the pointer; two touches pinch to zoom.
- Toolbar controls zoom, fit and camera reset. Keyboard `+`, `-`, `0`/Home and
  `R` provide the corresponding viewport actions.
- Experiment handles move cards by drag or arrow keys (Shift increases the step).
- Component gallery positions are fixed. Each canvas has its own camera.
- Camera and experiment positions persist in `maek:design-studio:<mode>:v1`
  localStorage keys. Invalid values are ignored or bounded. Storage failure
  shows a notice and keeps the current session usable.
- Example names copy verbatim; clipboard failure exposes a selectable input.
- Menus, tooltips and dialogs portal outside the transformed canvas. Focus and
  coordinates follow the actual shared component contracts.

There is no runtime example generator, deletion tool or prop editor.

## Verification

`node --test tests/unit/workspace-experience.test.mjs` covers camera math and
storage parsing. `npm run test:ui -- workspace-experience` exercises the studio
and preview lifecycle in an isolated Electron window, including clipboard and
quota failures. Physical touch/trackpad input remains a manual check.

## Button states

The existing Button gallery includes all semantic variants, default/sm/compact/lg/icon sizes, disabled variants, a busy example and a keyboard-focus specimen. Use the studio theme switch and actual hover/Tab interactions to check the live shared components.
