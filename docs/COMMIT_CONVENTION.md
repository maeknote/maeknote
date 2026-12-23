# Commit Convention

Maek Note follows [Conventional Commits](https://www.conventionalcommits.org/) with project-specific customizations.

## Format

```
<type>(<scope>): <subject>

<body>
```

- **Scope** is optional
- **Body** is optional

## Types

| Type       | Purpose                                    | Example                                                    |
| ---------- | ------------------------------------------ | ---------------------------------------------------------- |
| `feat`     | New feature or capability                  | `feat(editor): add slash command menu`                     |
| `enhance`  | Improve existing feature                   | `enhance(editor): improve auto-save reliability`           |
| `fix`      | Bug fix                                    | `fix(explorer): resolve drag-drop crash on nested folders` |
| `refactor` | Code restructuring, no behavior change     | `refactor(fs): extract watch root selection`               |
| `style`    | CSS / visual-only changes                  | `style(design): update sidebar hover colors`               |
| `docs`     | Documentation only                         | `docs: add database schema guide`                          |
| `chore`    | Maintenance, config, dependencies, cleanup | `chore(deps): bump electron to v39`                        |
| `build`    | Build system / packaging changes           | `build: update electron-builder config for arm64`          |

### `feat` vs `enhance`

- **`feat`**: Something that didn't exist before. A new capability, screen, or integration.
- **`enhance`**: Improving something that already works. Better UX, performance, reliability, or extended behavior.

Examples:

- `feat(explorer): add folder icons` — new UI that didn't exist
- `enhance(explorer): add keyboard shortcuts to folder icons` — improving existing folder icons

## Scopes

Scopes are **optional**. Omit when changes span multiple domains or when the type alone is descriptive enough.

### Feature Scopes

| Scope      | Maps to                           |
| ---------- | --------------------------------- |
| `editor`   | `src/renderer/features/editor/`   |
| `explorer` | `src/renderer/features/explorer/` |
| `settings` | `src/renderer/features/settings/` |

### Infrastructure Scopes

| Scope     | Maps to                                 |
| --------- | --------------------------------------- |
| `main`    | `src/main/` (general main process)      |
| `preload` | `src/preload/`                          |
| `shared`  | `src/shared/`                           |
| `ipc`     | IPC channels across main/preload/shared |
| `fs`      | `src/main/fs/`                          |
| `maek`    | `src/main/maek/`                        |

### UI Scopes

| Scope        | Maps to                           |
| ------------ | --------------------------------- |
| `design`     | `src/renderer/shared/design/`     |
| `components` | `src/renderer/shared/components/` |
| `layout`     | `src/renderer/layouts/`           |

### Other Scopes

| Scope  | Maps to                           |
| ------ | --------------------------------- |
| `deps` | `package.json` dependency changes |

## Rules

### Subject Line

- Maximum **72 characters** (type + scope + subject combined)
- Start with **lowercase** letter
- Use **imperative mood** ("add feature" not "added feature")
- No period at the end
- **English only**

### Body

- Optional — use when the "why" isn't obvious from the subject
- Wrap at **100 characters** per line
- Separate from subject with a blank line
- Explain motivation, context, or trade-offs

### Multi-Scope Changes

When a commit touches multiple scopes, **omit the scope** and describe the scope in the body if needed.

```
enhance: improve file handling and UI updates

Update auto-save logic in editor, add loading states to explorer,
and refine toast notification timing.
```

## Examples

### Simple commits

```
feat(editor): add slash command menu
fix(editor): prevent duplicate saves on retry
enhance(explorer): improve drag-drop visual feedback
refactor(maek): split database handlers into smaller modules
style(design): adjust dark mode contrast ratios
docs: add commit convention guide
chore(deps): update react to v19.1
build: add notarization step for macOS builds
```

### Commit with body

```
enhance(editor): improve auto-save reliability

Debounce save operations to prevent rapid successive writes.
Add error recovery for failed saves with user notification.
```

```
refactor(ipc): consolidate channel definitions

Move scattered channel name strings into constants.ts.
This prevents typo-related bugs and makes channels discoverable.
```
