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

## Key Colors

- **Primary Black** `#2C2C2C`
- **Background White** `#F8F7F2`
- **Point Red** `#C04E3E`
