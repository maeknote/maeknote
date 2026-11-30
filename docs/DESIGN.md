# Design System Guide

> UI design tokens, styling conventions, component patterns

**IMPORTANT**: All styling decisions **must** follow this design system.

---

## 1. Design System Location

All design tokens and shared UI components are centralized in `src/renderer/shared/`:

| Directory               | Purpose                                                |
| ----------------------- | ------------------------------------------------------ |
| `shared/design/tokens/` | TypeScript design tokens (colors, typography, effects) |
| `shared/design/css/`    | CSS variables, effects, global styles                  |
| `shared/components/`    | Shared UI components (Button, Header, Toast, etc.)     |

### CSS File Structure

| File                | Purpose                                                  |
| ------------------- | -------------------------------------------------------- |
| `css/index.css`     | Entry point - imports all CSS and Tailwind directives    |
| `css/variables.css` | CSS custom properties (light + dark theme), base resets  |
| `css/effects.css`   | Reusable effect classes (glass-surface, menu-item, etc.) |
| `css/global.css`    | Body, root, code elements, Electron window controls      |

The CSS entry point (`index.css`) is imported directly in `main.tsx`.

### Dark Mode

Dark mode is implemented via the `[data-theme="dark"]` CSS attribute selector on the root element. All CSS variables defined in `variables.css` have dark-theme overrides. The theme is applied at startup based on the `theme` setting (`light`, `dark`, or `system`). The Electron main process also reads the theme setting to set the initial `backgroundColor` of the window, preventing a white flash on dark mode startup.

---

## 2. Using Design Tokens

### In TypeScript/React

```typescript
import { colors, typography, effects } from '@renderer/shared/design'

// Access token values directly
const primaryColor = colors.accent.red // '#C04E3E'
const fontStack = typography.fontFamily.sans
```

### In CSS/Tailwind

```css
/* Use CSS variables */
.my-element {
  color: var(--color-maek-red);
  background: var(--glass-bg);
  box-shadow: var(--shadow-floating);
}
```

```tsx
/* Use Tailwind classes */
<div className="text-maek-red bg-warm-vellum shadow-floating" />
```

### Glass Surface Effect

Use the predefined glass surface class for popover/menu backgrounds:

Dropdowns, popovers, and modals use the current theme's warm vellum color at
70% opacity with backdrop blur. `--glass-bg` mixes `--color-warm-vellum` with
transparent, and `--modal-bg` and `--modal-blur` share the glass values.
Use `glass-surface` for menus and popovers and `glass-modal` for dialogs.
Every `FloatingMenu` uses `glass-surface` as is; do not layer another surface
class on top, so all menus share the same 14px radius, border, and shadow.
Dialog backdrops use `bg-black/20 backdrop-blur-sm`. Avoid overriding these
surfaces with white or document backgrounds. Apply transparency to the
background only so text and controls remain fully opaque.

```css
.my-popover {
  /* Applies backdrop blur, border, shadow */
  @apply glass-surface;
  border-radius: var(--radius-2xl);
}
```

Or use CSS class directly:

```tsx
<div className="glass-surface">...</div>
```

---

## 3. Styling System

- **Tailwind CSS** (JIT mode) — keep class lists readable
- Use **CSS variables** for theme tokens in `shared/design/css/variables.css`
- **Shadcn/UI** components as base, customized with Tailwind
- Import shared components: `import { Button } from '@renderer/shared/components'`

---

## 4. Color Palette

### Panel Backgrounds

The window shell is flat. Chrome surfaces share one color and the document area
uses another; nothing draws a border between them.

| Area                        | Tailwind class   | CSS Variable          |
| --------------------------- | ---------------- | --------------------- |
| Sidebar (Explorer), tab bar | `bg-warm-vellum` | `--color-warm-vellum` |
| Document area (center)      | `bg-surface`     | `--color-paper-white` |

### Opacity Variants of the Accent

`maek-red` is mapped in `tailwind.config.js` as a function, so opacity classes
such as `bg-maek-red/10` or `border-maek-red/30` are generated. They render as
`color-mix(in srgb, var(--color-maek-red) <n>%, transparent)` and follow the
user's key color.

### Text Colors

| Purpose     | Color     | CSS Variable            |
| ----------- | --------- | ----------------------- |
| Primary     | `#171717` | `--color-neutral-ink`   |
| Secondary   | `#6B7280` | `--color-muted-text`    |
| Placeholder | `#9ca3af` | `--color-text-tertiary` |

### Accent (Dynamic Key Color)

Accent color is user-configurable in Settings > General > Key Color.

| Color Name         | Default   | CSS Variable        |
| ------------------ | --------- | ------------------- |
| Maek Red (default) | `#C04E3E` | `--color-maek-red`  |
| Blue               | `#3E6BC0` | `--color-swiss-red` |
| Green              | `#3E8C5C` | `--color-swiss-red` |
| Purple             | `#6B3EC0` | `--color-swiss-red` |
| Orange             | `#C07A3E` | `--color-swiss-red` |
| Pink               | `#C03E7A` | `--color-swiss-red` |

The `--color-swiss-red` CSS variable is dynamically updated at runtime via `applyKeyColor()` in the settings feature. Always use this variable for accent colors to support user customization.

### Destructive

| Purpose             | CSS Variable                      |
| ------------------- | --------------------------------- |
| Destructive actions | `--color-destructive` (`#dc2626`) |

### Semantic / Component Colors

Additional CSS variables for specific UI contexts (defined in `variables.css`, with dark-mode overrides):

| Purpose              | CSS Variable                   |
| -------------------- | ------------------------------ |
| Input background     | `--color-input-bg`             |
| Input border         | `--color-input-border`         |
| Input border (focus) | `--color-input-border-focus`   |
| Overlay background   | `--color-overlay-bg`           |
| Tooltip background   | `--color-tooltip-bg`           |
| Tooltip text         | `--color-tooltip-text`         |
| Slider track         | `--color-slider-track`         |
| Toggle background    | `--color-toggle-bg`            |
| Toggle knob          | `--color-toggle-knob`          |
| Checkbox border      | `--color-checkbox-border`      |
| Destructive hover    | `--color-destructive-hover-bg` |

---

## 5. Shell, Sidebar, and Tabs

### Flat Shell

`layouts/MainLayout.tsx` has two columns: the sidebar and the document area,
edge to edge. There is no right panel, outer padding, card radius, or card
border. The sidebar is separated from the document area by color only.

### Sidebar Width

The sidebar resizes with `SidePanelResizer` (`shared/components`), a 12px
invisible hit area on its right edge. Drag it, or focus it and press ←/→ to
move 16px.

| Default | Collapses when dragged below | Maximum                   |
| ------- | ---------------------------- | ------------------------- |
| 300px   | 150px                        | `min(70vw, window − 400)` |

- The document area keeps at least 400px. In a narrow window the rendered
  width shrinks, but the saved width does not change.
- Width and collapse state persist in `appSettings.layout` (`leftWidth`,
  `isLeftCollapsed`). `layout` is always written whole because settings merge
  top-level keys only.
- A sidebar collapsed by dragging reopens at the width it had before the drag.

### Rows and Tabs

Sidebar tree rows use a pill: `h-7 px-2 rounded-md text-sm`.

| State             | Classes                                     |
| ----------------- | ------------------------------------------- |
| Active / selected | `bg-maek-red/10 text-maek-red`              |
| Inactive          | `text-neutral-ink hover:bg-surface-overlay` |

The tab bar and sidebar header are 40px tall. The document header is 32px tall
to align with the sidebar workspace button and has no bottom divider.
Its breadcrumbs and file name use 12px text, matching the editor tabs.
Editor tabs are straight, not pills: each tab fills the 40px bar height with a
`border-subtle` divider on its right, inset 12px from the top and bottom (16px tall; hidden on the active tab and the tab just
before it), and the bar has a 1.5px `border-subtle`
line at the bottom.

| State    | Classes                                                                                                                                           |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Active   | `bg-surface text-neutral-ink`, close button always visible; a flat white fill matching the document background, with no border or rounded corners |
| Inactive | `text-muted-text hover:bg-surface-overlay hover:text-neutral-ink`                                                                                 |

Do not set
`aria-selected` on tabs: a global rule in `variables.css` paints
`[aria-selected="true"]` borders `maek-red`.

Expanded tab groups underline the group header and their tabs with a 1px line in
the group color. The active tab in a group drops the underline and shows a 2px
bar in the group color along its top edge instead (no side borders). The group
header has no right divider.

### File Names

`FileNameLabel` (`shared/components`) renders a file name with a muted
extension (`note` + muted `.md`). With `typeLabel` it renders the name followed
by a muted label, used for `Database` folders. The tree and the
tab bar show no file type icons.

### Chrome Buttons

Defined in `css/effects.css`:

| Class                    | Size  | Use                                   |
| ------------------------ | ----- | ------------------------------------- |
| `.icon-button`           | 28×28 | Icon actions in rows, tab bar, footer |
| `.sidebar-toggle-button` | 32×28 | Opening or closing a side panel       |

Buttons inside an Electron drag region also need `-webkit-app-region: no-drag`
(the `no-drag` class or an inline style).

### Tooltips

`GlobalTooltip` (mounted once in `App.tsx`) renders every hover/focus hint in a
portal on `<body>` using Floating UI, so panel overflow never clips it and it
flips/shifts to stay 8px inside the window. Do not add CSS `::before`/`::after`
tooltips or hover `<span>` hints.

| Source                                                  | Shown when                           |
| ------------------------------------------------------- | ------------------------------------ |
| `data-tooltip="…"` on any element                       | Always (also disabled buttons)       |
| `data-hover-hint="…"` on a button                       | Button is enabled                    |
| `aria-label` on an icon-only button (only SVG children) | Button is enabled and has no `title` |

Icon-only controls must have an `aria-label` (use `data-hover-hint` when the
visible hint should be shorter, e.g. table grips "Row 3 options" / "Row options").
Prefer real `<button type="button">` over clickable `div`s so they are focusable.

Hints show on hover and on keyboard focus (`:focus-visible`) and hide on leave,
blur, pointer-down elsewhere, or Escape. Default placement is below the anchor;
`data-tooltip-placement="top"` prefers above. `data-no-tooltip` opts out. Style:
`.global-tooltip` in `effects.css`.

### Dialogs

Modal dialogs use `@radix-ui/react-dialog` for the focus trap, Escape and
outside-click handling, and accessible name/description. Pass
`useRestoreFocus(open)` from `shared/hooks` to `onCloseAutoFocus` so focus
returns to the opener (Radix only restores to a `Dialog.Trigger`).

- `ConfirmDialog` (`shared/components`): destructive confirmations. Lists up
  to five target names for multi-item actions, and `busy` locks both buttons
  and blocks Escape/outside-click until the action finishes.
- `FloatingMenu` dropdowns inside a dialog keep working: the menu has
  `pointer-events-auto`, and the dialog ignores outside interactions inside
  `.menu-container[role="menu"]` and leaves Escape to an open menu (see
  `SettingsModal`).

---

## 6. Typography

| Purpose                                 | Font               | CSS Variable       |
| --------------------------------------- | ------------------ | ------------------ |
| Interface (menus, sidebar, buttons)     | Inter + Pretendard | `var(--font-sans)` |
| Context & Data (tags, file paths, code) | JetBrains Mono     | `var(--font-mono)` |
| Editor body                             | Inter + Pretendard | `var(--font-sans)` |

---

## 7. Effects

### Border Radius Scale

| Size | Value  | Purpose                 |
| ---- | ------ | ----------------------- |
| sm   | `4px`  | Small elements          |
| md   | `6px`  | Menu items              |
| lg   | `8px`  | Large items             |
| xl   | `10px` | Toolbars                |
| 2xl  | `14px` | Context menus, popovers |

### Shadows

| Name                | Purpose            |
| ------------------- | ------------------ |
| `--shadow-floating` | Floating elements  |
| `--shadow-panel`    | Glass panels       |
| `--glass-shadow`    | Liquid glass menus |

### Transitions

| Name                  | Duration | Purpose              |
| --------------------- | -------- | -------------------- |
| `--transition-fast`   | 120ms    | Hover, active states |
| `--transition-normal` | 150ms    | Menu visibility      |

---

## 8. Focus States

- Controls use a theme-aware background change on keyboard focus; the global outline reset remains in place.
- Do not use Tailwind `ring-*` or `focus-visible:ring-*` utilities
- Use `.focus-bg` / `--color-hover` for keyboard navigation so both themes remain visible.
- Use maek-red outline for tree items: `outline: 2px solid var(--color-maek-red)`
- Dialog buttons, settings cards/swatches and settings navigation use the existing `.focus-ring-red` class (key color outline on `:focus-visible` only)

---

## 9. Adding New Tokens

1. Add TypeScript token in appropriate file in `shared/design/tokens/`
2. Add CSS variable in `shared/design/css/variables.css`
3. Add Tailwind mapping in `tailwind.config.js` if needed
4. Update this document

---

## 10. Document Viewer Chrome

All format previews (PDF, DOCX, PPTX, XLSX, CSV, text, code, image) share one
flat shell via `DocumentViewer` and the file header slot. The shell is
edge-to-edge: no card radius, decorative border, floating shadow, or nested
double-card around the document.

| Element                                                    | Spec                                                                                                                                                                     |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Header (file header / standalone `.preview-frame-toolbar`) | 32px tall, flush (no second toolbar row)                                                                                                                                 |
| Action button (`.preview-frame-icon-button`)               | 28×28px, 16px icon, flat — no border/radius/background/shadow or press scale                                                                                             |
| Action button states                                       | hover = icon color change only; `:focus-visible` = theme-aware background and ink; `[aria-pressed]`/`[data-active]` = inked color; `:disabled` = 0.5 opacity             |
| Document sheet (`.preview-surface`)                        | white page with no border, radius or shadow; keeps page aspect ratio and inter-page gap for PDF/PPTX/DOCX                                                                |
| Page gutter (`.preview-gutter`)                            | `--color-preview-gutter` (warm concrete) behind paged previews (PDF/PPTX/DOCX) so pages stand out without a border; grid formats (XLSX/CSV) stay on the plain background |

Layout rules:

- `DocumentViewer` owns common placement, the toolbar slot, the scroll
  viewport, and an optional `footer` slot (rendered outside the scroll area,
  e.g. XLSX sheet tabs).
- Page formats (PDF/PPTX/DOCX) use the default centered page padding. Grid
  formats (XLSX/CSV) pass `scrollClassName="p-0"` so the grid starts flush.
- Icon-only actions get an English `aria-label`; `GlobalTooltip` renders the
  hint automatically. Narrow split panes scroll the header actions
  horizontally instead of wrapping to a second line.

---

## 11. Inline Images

Images inside notes sit flush with the document: no decorative border, radius,
or shadow. Selected and resizing images use a thin key-color outline. Resize
grips stay neutral until hovered or dragged and appear only on image hover,
selection, or control focus. Keep their hit areas larger than the visible grips.

The delete action uses the shared 28px `preview-frame-icon-button` with a
theme-aware paper background for contrast over image content. It appears on
image hover, selection, or keyboard focus, with destructive color on hover/focus.
Loading and unavailable-image states use a flat soft surface, subtle left rule,
muted status text, and monospaced paths. All colors follow theme tokens.

## 12. Actions and Database Controls

Use the existing `Button` variants with semantic theme tokens. Primary actions
use the key color, cancel/back/close use `ghost`, and destructive is reserved for
data deletion or errors. Removing a filter or sort is a neutral action. `outline`
is available when an action needs a separate boundary. All variants have a visible
keyboard-focus state and share disabled opacity. Native buttons default to
`type="button"`; form submissions explicitly opt into `submit`.

| Context                                                         | Spec                                                               |
| --------------------------------------------------------------- | ------------------------------------------------------------------ |
| Dialog confirmations, onboarding navigation, permission banners | `size="sm"`: 36px, 14px text, 6px radius                           |
| Draft Save/Cancel, compact actions and empty-state setup        | `size="compact"`: 28px, 12px text, 6px radius                      |
| Database toolbar triggers                                       | `.database-toolbar-button`: 28px, 12px text                        |
| Chrome icon actions                                             | `.icon-button`: 28×28px, 16px icon, 6px radius                     |
| Note overlays (math, code, image)                               | `.preview-frame-icon-button`: flat 28×28px, 16px icon              |
| Popover inputs                                                  | `.database-input`: 28px, semantic input tokens; textareas can grow |

The existing 40px default and 44px `lg` remain available for deliberately spacious
standalone actions and the Design Studio size specimens. Dialog actions explicitly
use 36px. Settings cards no longer override confirmation buttons to 32px.
Dialog and onboarding buttons retain `.focus-ring-red` as the documented outline
exception. Hidden title, code, math and day-add actions reveal on keyboard focus.
Icon-only actions use English `aria-label`s and the shared GlobalTooltip.

Use **Save** for committing drafts, **Cancel** for discarding them, and **Done**
for closing an editor whose changes are already applied live (math and filters).
Preserve pending locks, failed-save drafts, Escape and outside-click behavior.

Document images and math previews are flat; code source keeps its soft token
background with a flat header. Source text uses `--font-mono`; KaTeX fonts and
Mermaid's measurement font remain renderer-owned. Menus and dialogs retain one
shared glass surface without extra shadow overrides.

Database data units keep their own geometry: kanban cards have 8px corners,
calendar/timeline bars use 6px segment corners, and user-selected lane/tag colors
remain meaningful. Use neutral structure borders and no decorative hover shadows;
drag feedback may use `shadow-floating`. Calendar day headers reserve 36px for
the 28px add control and share this offset with the event overlay. Timeline titles
switch from white over the bar to neutral ink outside it, including short events.
Toolbar actions scroll horizontally in narrow panes instead of shrinking.

## Related Documents

- [docs/FRONTEND.md](./FRONTEND.md) - Frontend architecture and conventions
- [docs/features/](./features/) - Feature documentation

### Pane drag feedback

Pane composition drops use the user's key color. A middle drop fills the pane
with a 135° gradient of 6%, 3% and 0.5%; an edge drop fills the half the new pane
would take, from 3% at the new divider to 11% at the outer edge, and draws the
divider as a 2px line at 70% with a 3px 14% glow. The preview outline is 1px
solid at 45%; the source pane keeps a 1px dashed outline at 30%, and a single tab
being dragged shows a dashed 60% outline, dimming to 0.5 opacity when the drop
would take it out of the tab bar. Keep document contents fully opaque. The glass
card shows two lines only: the note name and the action (or, in muted text, the
reason a drop is refused). It sits in the preview half when that half is at least
220×120px, otherwise in the middle of the pane. Refused drops use a neutral
dashed outline and 6px hatch. The only motion is the preview region changing
shape (140ms, `cubic-bezier(0.2, 0, 0, 1)`), the tab dim (100ms) and the 180ms
completion fade; there is no pointer ghost, pulse or sweep, and reduced motion
removes all of them.
