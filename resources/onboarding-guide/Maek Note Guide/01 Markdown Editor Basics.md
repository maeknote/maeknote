# Markdown Editor Basics

Maek Note edits Markdown files with a rich editor. Type `/` on an empty line to open the slash menu. Most commands also match common Markdown shortcuts.

## Slash Menu Commands

### Heading 1

Shortcut: `#`

# Main title

Use this for the main title of a note.

### Heading 2

Shortcut: `##`

## Section

Use this for major sections inside a note.

### Heading 3

Shortcut: `###`

### Smaller section

Use this for smaller subsections.

### Bullet List

Shortcut: `-`

- First idea
- Second idea
- Third idea

### Ordered List

Shortcut: `1.`

1. Draft the outline
2. Review the details
3. Save the final note

### Task List

Shortcut: `[]`

- [ ] Draft the outline
- [ ] Review the note
- [x] Save references

### Quote

Shortcut: `>`

> Keep source notes close to the work they support.

### Table

Command: `/table`

| Field    | Example     | Purpose             |
| -------- | ----------- | ------------------- |
| Status   | In Progress | Track current stage |
| Owner    | You         | Record owner        |
| Due date | 2026-06-01  | Plan follow-up      |

### Code Block

Shortcut: ` ``` `

```ts
const workspace = 'local-first'
const savedOnDisk = true
```

### Math Block

Shortcut: `$$`

$$
\int_0^1 x^2 dx = \frac{1}{3}
$$

### Divider

Shortcut: `---`

---

### Link to Note

Shortcut: `[[`

Open [Database Basics](./03%20Database%20Basics.md) from this note.

You can also link to the sample database: [Example Projects](./Example%20Projects).

### Image

Command: `/image`

Use this command to import an image file into the current note. After import, the image is copied into the workspace and rendered in the editor.

![Example image](./assets/example-image.svg)

## Markdown Source Examples

Use these when you want to type Markdown directly instead of using the slash menu.

### Headings

```md
# Main title

## Section

### Smaller section
```

### Lists

```md
- First idea
- Second idea
- Third idea

1. Draft the outline
2. Review the details
3. Save the final note
```

### Tasks

```md
- [ ] Draft the outline
- [ ] Review the note
- [x] Save references
```

### Quote

```md
> Keep source notes close to the work they support.
```

### Table

```md
| Field    | Example     | Purpose             |
| -------- | ----------- | ------------------- |
| Status   | In Progress | Track current stage |
| Owner    | You         | Record owner        |
| Due date | 2026-06-01  | Plan follow-up      |
```

### Code

````markdown
```ts
const workspace = 'local-first'
const savedOnDisk = true
```
````

### Math

```md
$$
\int_0^1 x^2 dx = \frac{1}{3}
$$
```

### Link

```md
[Database Basics](./03%20Database%20Basics.md)
```

## Frontmatter

Some notes start with YAML frontmatter:

```md
---
status: draft
tags:
  - writing
  - research
---
```

Use frontmatter for metadata you want to keep with the note.
