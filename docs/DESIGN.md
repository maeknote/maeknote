# Design System Guide

> UI design tokens, styling conventions, component patterns

**IMPORTANT**: All styling decisions **must** follow this design system.

---

## 1. Design System Location

All design tokens and shared UI components are centralized in `src/renderer/shared/`:

| Directory | Purpose |
|-----------|---------|
| `shared/design/tokens/` | TypeScript design tokens (colors, typography, effects) |
| `shared/design/css/` | CSS variables, effects, global styles |
| `shared/components/` | Shared UI components (Button, Header, Toast, etc.) |

### CSS File Structure

| File | Purpose |
|------|---------|
| `css/index.css` | Entry point - imports all CSS and Tailwind directives |
| `css/variables.css` | CSS custom properties (light + dark theme), base resets |
| `css/effects.css` | Reusable effect classes (glass-surface, menu-item, etc.) |
| `css/global.css` | Body, root, code elements, Electron window controls |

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

| Area | Tailwind class | CSS Variable |
|------|----------------|--------------|
| Sidebar (Explorer), tab bar | `bg-warm-vellum` | `--color-warm-vellum` |
| Document area (center) | `bg-surface` | `--color-paper-white` |

### Opacity Variants of the Accent

`maek-red` is mapped in `tailwind.config.js` as a function, so opacity classes
such as `bg-maek-red/10` or `border-maek-red/30` are generated. They render as
`color-mix(in srgb, var(--color-maek-red) <n>%, transparent)` and follow the
user's key color.

### Text Colors

| Purpose | Color | CSS Variable |
|---------|-------|--------------|
| Primary | `#171717` | `--color-neutral-ink` |
| Secondary | `#6B7280` | `--color-muted-text` |
| Placeholder | `#9ca3af` | `--color-text-tertiary` |

### Accent (Dynamic Key Color)

Accent color is user-configurable in Settings > General > Key Color.

| Color Name | Default | CSS Variable |
|------------|---------|--------------|
| Maek Red (default) | `#C04E3E` | `--color-maek-red` |
| Blue | `#3E6BC0` | `--color-swiss-red` |
| Green | `#3E8C5C` | `--color-swiss-red` |
| Purple | `#6B3EC0` | `--color-swiss-red` |
| Orange | `#C07A3E` | `--color-swiss-red` |
| Pink | `#C03E7A` | `--color-swiss-red` |

The `--color-swiss-red` CSS variable is dynamically updated at runtime via `applyKeyColor()` in the settings feature. Always use this variable for accent colors to support user customization.

### Destructive

| Purpose | CSS Variable |
|---------|--------------|
| Destructive actions | `--color-destructive` (`#dc2626`) |

### Semantic / Component Colors

Additional CSS variables for specific UI contexts (defined in `variables.css`, with dark-mode overrides):

| Purpose | CSS Variable |
|---------|--------------|
| Input background | `--color-input-bg` |
| Input border | `--color-input-border` |
| Input border (focus) | `--color-input-border-focus` |
| Overlay background | `--color-overlay-bg` |
| Tooltip background | `--color-tooltip-bg` |
| Tooltip text | `--color-tooltip-text` |
| Slider track | `--color-slider-track` |
| Toggle background | `--color-toggle-bg` |
| Toggle knob | `--color-toggle-knob` |
| Checkbox border | `--color-checkbox-border` |
| Destructive hover | `--color-destructive-hover-bg` |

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

| Default | Collapses when dragged below | Maximum |
|---------|------------------------------|---------|
| 300px | 150px | `min(70vw, window − 400)` |

- The document area keeps at least 400px. In a narrow window the rendered
  width shrinks, but the saved width does not change.
- Width and collapse state persist in `appSettings.layout` (`leftWidth`,
  `isLeftCollapsed`). `layout` is always written whole because settings merge
  top-level keys only.
- A sidebar collapsed by dragging reopens at the width it had before the drag.

### Rows and Tabs

Sidebar tree rows use a pill: `h-7 px-2 rounded-md text-sm`.

| State | Classes |
|-------|---------|
| Active / selected | `bg-maek-red/10 text-maek-red` |
| Inactive | `text-neutral-ink hover:bg-surface-overlay` |

The tab bar and sidebar header are 40px tall. The document header is 32px tall
to align with the sidebar workspace button and has no bottom divider.
Its breadcrumbs and file name use 12px text, matching the editor tabs.
Editor tabs are straight, not pills: each tab fills the 40px bar height with a
`border-subtle` divider on its right, inset 12px from the top and bottom (16px tall; hidden on the active tab and the tab just
before it), and the bar has a 1.5px `border-subtle`
line at the bottom.

| State | Classes |
|-------|---------|
| Active | `bg-surface text-neutral-ink`, close button always visible; a flat white fill matching the document background, with no border or rounded corners |
| Inactive | `text-muted-text hover:bg-surface-overlay hover:text-neutral-ink` |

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

| Class | Size | Use |
|-------|------|-----|
| `.icon-button` | 28×28 | Icon actions in rows, tab bar, footer |
| `.sidebar-toggle-button` | 32×28 | Opening or closing a side panel |

Buttons inside an Electron drag region also need `-webkit-app-region: no-drag`
(the `no-drag` class or an inline style).

### Tooltips

`GlobalTooltip` (mounted once in `App.tsx`) renders every hover/focus hint in a
portal on `<body>` using Floating UI, so panel overflow never clips it and it
flips/shifts to stay 8px inside the window. Do not add CSS `::before`/`::after`
tooltips or hover `<span>` hints.

| Source | Shown when |
|--------|-----------|
| `data-tooltip="…"` on any element | Always (also disabled buttons) |
| `data-hover-hint="…"` on a button | Button is enabled |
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

| Purpose | Font | CSS Variable |
|---------|------|--------------|
| Interface (menus, sidebar, buttons) | Inter + Pretendard | `var(--font-sans)` |
| Context & Data (tags, file paths, code) | JetBrains Mono | `var(--font-mono)` |
| Editor body | Inter + Pretendard | `var(--font-sans)` |

---

## 7. Effects

### Border Radius Scale

| Size | Value | Purpose |
|------|-------|---------|
| sm | `4px` | Small elements |
| md | `6px` | Menu items |
| lg | `8px` | Large items |
| xl | `10px` | Toolbars |
| 2xl | `14px` | Context menus, popovers |

### Shadows

| Name | Purpose |
|------|---------|
| `--shadow-floating` | Floating elements |
| `--shadow-panel` | Glass panels |
| `--glass-shadow` | Liquid glass menus |

### Transitions

| Name | Duration | Purpose |
|------|----------|---------|
| `--transition-fast` | 120ms | Hover, active states |
| `--transition-normal` | 150ms | Menu visibility |

---

## 8. Focus States

- **No focus ring** — all interactive elements use `outline: none` on focus
- Do not use Tailwind `ring-*` or `focus-visible:ring-*` utilities
- Use subtle background for keyboard navigation: `bg-black/[0.06]`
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

| Element | Spec |
|---------|------|
| Header (file header / standalone `.preview-frame-toolbar`) | 32px tall, flush (no second toolbar row) |
| Action button (`.preview-frame-icon-button`) | 28×28px, 16px icon, flat — no border/radius/background/shadow or press scale |
| Action button states | hover = icon color change only; `:focus-visible` outline; `[aria-pressed]`/`[data-active]` = inked color; `:disabled` = 0.5 opacity |
| Document sheet (`.preview-surface`) | white page with no border, radius or shadow; keeps page aspect ratio and inter-page gap for PDF/PPTX/DOCX |
| Page gutter (`.preview-gutter`) | `--color-preview-gutter` (warm concrete) behind paged previews (PDF/PPTX/DOCX) so pages stand out without a border; grid formats (XLSX/CSV) stay on the plain background |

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

## Related Documents

- [docs/FRONTEND.md](./FRONTEND.md) - Frontend architecture and conventions
- [docs/features/](./features/) - Feature documentation
