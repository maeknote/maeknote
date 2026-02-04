# Design Guide

> **📋 CRITICAL**: All styling decisions **must follow** this design system.

## Styling System

* **Tailwind CSS** (JIT mode) — keep class lists readable.
* Use **CSS variables** for theme tokens; store them in `:root` and reference in Tailwind config.
* Follow a consistent spacing scale.
* Use **Shadcn/UI** components as base, customize with Tailwind.
* Prefer component-scoped `*.module.css` when Tailwind classes become too verbose.

## Fonts

| **Usage** | **Font** | **CSS Variable** |
| --- | --- | --- |
| **1. Interface** (Menus, Sidebar, Buttons) | **Inter** (English) + **Pretendard** (Korean) | `var(--font-sans)` |
| **2. Context & Data** (Tags, File paths, Code) | **JetBrains Mono** | `var(--font-mono)` |
| **3. Editor Body** (User writing area) | **Inter** (English) + **Pretendard** (Korean) | `var(--font-sans)` |

## Focus States

* **No focus ring** — All interactive elements have `outline: none` on focus. Do NOT use Tailwind `ring-*` or `focus-visible:ring-*` utilities.
* If a focus indicator is needed for accessibility (e.g., keyboard navigation in tree views), use a subtle background change (`bg-black/[0.06]`) or existing hover styles instead.

## Key Colors

- **Primary Black** `#2C2C2C`
- **Background White** `#F8F7F2`
- **Point Red** `#C04E3E`
