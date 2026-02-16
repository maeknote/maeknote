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

| Panel | Color | CSS Variable |
|-------|-------|--------------|
| Editor (center) | `#FFFFFF` | `--color-paper-white` |
| Explorer (left) | `#F9F9F8` | `--color-fog-grey` |
| ChatPanel (right) | `#F2F2F0` | `--color-warm-concrete` |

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
| Chat table header | `--color-chat-table-header-bg` |
| Chat code background | `--color-chat-code-bg` |
| Destructive hover | `--color-destructive-hover-bg` |

---

## 5. Typography

| Purpose | Font | CSS Variable |
|---------|------|--------------|
| Interface (menus, sidebar, buttons) | Inter + Pretendard | `var(--font-sans)` |
| Context & Data (tags, file paths, code) | JetBrains Mono | `var(--font-mono)` |
| Editor body | Inter + Pretendard | `var(--font-sans)` |

---

## 6. Effects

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

## 7. Focus States

- **No focus ring** — all interactive elements use `outline: none` on focus
- Do not use Tailwind `ring-*` or `focus-visible:ring-*` utilities
- Use subtle background for keyboard navigation: `bg-black/[0.06]`
- Use maek-red outline for tree items: `outline: 2px solid var(--color-maek-red)`

---

## 8. Adding New Tokens

1. Add TypeScript token in appropriate file in `shared/design/tokens/`
2. Add CSS variable in `shared/design/css/variables.css`
3. Add Tailwind mapping in `tailwind.config.js` if needed
4. Update this document

---

## Related Documents

- [docs/FRONTEND.md](./FRONTEND.md) - Frontend architecture and conventions
- [docs/features/](./features/) - Feature documentation
