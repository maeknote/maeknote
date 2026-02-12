# Design Guide

> **📋 CRITICAL**: All styling decisions **must follow** this design system.

## Design System Location

All design tokens and shared UI components are centralized in `FE/src/renderer/shared/`:

| Directory | Purpose |
|-----------|---------|
| `shared/design/tokens/` | TypeScript design tokens (colors, typography, effects) |
| `shared/design/css/` | CSS variables, effects, and global styles |
| `shared/components/` | Shared UI components (Button, Header, Toast, etc.) |

### CSS Files Structure

| File | Purpose |
|------|---------|
| `css/index.css` | Entry point - imports all CSS and Tailwind directives |
| `css/variables.css` | CSS custom properties (colors, shadows, radius, etc.) |
| `css/effects.css` | Reusable effect classes (glass-surface, menu-item, etc.) |
| `css/global.css` | Body, root, code elements, Electron window controls |

The CSS entry point (`index.css`) is imported directly in `main.tsx`.

## Using Design Tokens

### In TypeScript/React

```typescript
import { colors, typography, effects } from '@renderer/shared/design'

// Access token values directly
const primaryColor = colors.accent.red // '#C04E3E'
const fontStack = typography.fontFamily.sans
```

### In CSS/Tailwind

```css
/* Using CSS variables */
.my-element {
  color: var(--color-swiss-red);
  background: var(--glass-bg);
  box-shadow: var(--shadow-floating);
}
```

```tsx
/* Using Tailwind classes */
<div className="text-swiss-red bg-warm-vellum shadow-floating" />
```

### Glass Surface Effect

For popover/menu backgrounds, use the pre-defined glass surface class:

```css
.my-popover {
  /* Applies backdrop blur, border, and shadow */
  @apply glass-surface;
  border-radius: var(--radius-2xl);
}
```

Or use CSS classes directly:

```tsx
<div className="glass-surface">...</div>
```

## Styling System

* **Tailwind CSS** (JIT mode) — keep class lists readable
* Use **CSS variables** for theme tokens from `shared/design/css/variables.css`
* Use **Shadcn/UI** components as base, customize with Tailwind
* Import shared components: `import { Button } from '@renderer/shared/components'`

## Color Palette

### Panel Backgrounds
| Panel | Color | CSS Variable |
|-------|-------|--------------|
| Editor (Center) | `#FFFFFF` | `--color-paper-white` |
| Explorer (Left) | `#F9F9F8` | `--color-fog-grey` |
| ChatPanel (Right) | `#F2F2F0` | `--color-warm-concrete` |

### Text Colors
| Usage | Color | CSS Variable |
|-------|-------|--------------|
| Primary | `#171717` | `--color-neutral-ink` |
| Secondary | `#6B7280` | `--color-muted-text` |
| Placeholder | `#9ca3af` | `--color-text-tertiary` |

### Accent (Dynamic Key Color)

The accent color is user-configurable via Settings > General > Key Color.

| Color Name | Default Value | CSS Variable |
|------------|---------------|--------------|
| Swiss Red (default) | `#C04E3E` | `--color-swiss-red` |
| Blue | `#3E6BC0` | `--color-swiss-red` |
| Green | `#3E8C5C` | `--color-swiss-red` |
| Purple | `#6B3EC0` | `--color-swiss-red` |
| Orange | `#C07A3E` | `--color-swiss-red` |
| Pink | `#C03E7A` | `--color-swiss-red` |

The `--color-swiss-red` CSS variable is updated dynamically at runtime via `applyKeyColor()` in the settings feature. Always use this variable for accent colors to support user customization.

| Usage | CSS Variable |
|-------|--------------|
| Destructive | `--color-destructive` (`#dc2626`) |

## Typography

| **Usage** | **Font** | **CSS Variable** |
|-----------|----------|------------------|
| Interface (Menus, Sidebar, Buttons) | Inter + Pretendard | `var(--font-sans)` |
| Context & Data (Tags, File paths, Code) | JetBrains Mono | `var(--font-mono)` |
| Editor Body | Inter + Pretendard | `var(--font-sans)` |

## Effects

### Border Radius Scale
| Size | Value | Usage |
|------|-------|-------|
| sm | `4px` | Small elements |
| md | `6px` | Menu items |
| lg | `8px` | Larger items |
| xl | `10px` | Toolbar |
| 2xl | `14px` | Context menus, popovers |

### Shadows
| Name | Usage |
|------|-------|
| `--shadow-floating` | Floating elements |
| `--shadow-panel` | Glass panels |
| `--glass-shadow` | Liquid glass menus |

### Transitions
| Name | Duration | Usage |
|------|----------|-------|
| `--transition-fast` | 120ms | Hover, active states |
| `--transition-normal` | 150ms | Menu visibility |

## Focus States

* **No focus ring** — All interactive elements have `outline: none` on focus
* Do NOT use Tailwind `ring-*` or `focus-visible:ring-*` utilities
* For keyboard navigation, use subtle background: `bg-black/[0.06]`
* For tree items, use swiss-red outline: `outline: 2px solid var(--color-swiss-red)`

## Adding New Tokens

1. Add TypeScript token to appropriate file in `shared/design/tokens/`
2. Add CSS variable to `shared/design/css/variables.css`
3. Add Tailwind mapping in `tailwind.config.js` if needed
4. Update this documentation
