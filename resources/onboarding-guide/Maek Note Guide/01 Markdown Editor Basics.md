# Markdown Editor Basics

Maek Note edits Markdown files with a rich editor. You can type normally, use Markdown shortcuts, and keep the underlying file portable.

## Common Markdown

Use headings to structure notes:

```md
# Main title
## Section
### Smaller section
```

Use lists for quick structure:

```md
- First idea
- Second idea
- Third idea
```

Use task lists when you need checkboxes:

```md
- [ ] Draft the outline
- [ ] Review the notes
- [x] Save references
```

Use code fences for commands or snippets:

```md
```ts
const note = 'local-first'
```
```

## Links

Paste a URL to create a normal web link.

Use `[[` to link to another note from your workspace. The picker opens near the cursor and lets you search before inserting the link.

## Math

Inline math uses dollar signs:

```md
$E = mc^2$
```

Block math uses double dollar signs:

```md
$$
\int_0^1 x^2 dx = \frac{1}{3}
$$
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
