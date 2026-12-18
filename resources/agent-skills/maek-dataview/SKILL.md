---
name: maek-dataview
description: Build HTML pages that query notes across a Maek Note workspace by their YAML frontmatter, like Obsidian Dataview, and show them as tables, boards, lists or charts. Ships a ready notes browser with filters, sorting and column choice.
metadata:
  maek-page-api: "1"
  skill-version: "1.1.0"
  display-name: "Dataview"
  request-starter: "Use the /maek-dataview skill to build the following:"
  request-hint: "a table of notes that have a due date, newest first"
---

# Maek Dataview

Formula: an HTML page in the workspace + `_api/page.js` + `MaekPage.connect()` + `page.query({...})` → render.
`page.query()` reads the YAML frontmatter of every note in the workspace. It is read-only. There is no query language: you write the filter object and the rendering in JavaScript.

- Exact types: `page.d.ts` in this folder (`MaekNoteQuery`, `MaekNote`, `MaekNoteQueryResult`).
- Ready page: copy `templates/notes.html` (a notes browser: search, filters, sort, columns). Change it, or use it as the starting point for a board, calendar list or chart.
- Saving files from the same page (for example a page's own settings) follows the `maek-html` skill.

## Query

```js
const page = await MaekPage.connect();
const { notes, total, scanned, keys } = await page.query({
  from: 'projects',                         // optional folder, scanned with subfolders; default: whole workspace
  where: {
    status: 'active',                       // equality; on a list it means "contains"
    tags: { has: 'q4' },
    due: { gte: '2026-11-01', lt: '2026-12-01' },
    owner: { exists: true },
    'file.folder': { startsWith: 'projects' }
  },
  sort: [{ key: 'due', dir: 'asc' }],       // missing values sort last
  limit: 200                                // default 500, max 5000
});
// notes: [{ path, title, mtime, frontmatter }]  keys: [{ key, count }] (column candidates)
```

| Condition | Meaning |
|---|---|
| a value | equal (`"5"` and `5` match); on a list, the list contains it; `null` means missing |
| `{ eq, ne }` | equal / not equal |
| `{ in: [...] }` | one of |
| `{ has }` | the list contains it (tags) |
| `{ exists: true \| false }` | the key is set / missing or empty |
| `{ gt, gte, lt, lte }` | numbers numerically, dates (`YYYY-MM-DD`) and text in order |
| `{ startsWith, contains }` | text; `contains` ignores case and also checks list items |
| `{ words }` | every word of a search box query appears, in any order (ignores case; on a list, any item per word). Use it for search boxes: `'file.name': { words: input.value }` |

`file.path`, `file.name` (title), `file.folder` and `file.mtime` work in `where` and `sort` like frontmatter keys. All conditions must match; for "or", run two queries or filter `notes` in JavaScript.

## Rules

- Only notes **with** a frontmatter block are returned. Hidden folders, `.maek`, ignored folders (`node_modules` and the like), folders hidden in the app's explorer settings, and symlinks are never scanned.
- The first query of a page asks the user once (Allow / Deny). On `MaekPage.PermissionDenied`, show a clear message; do not retry in a loop. `page.readGranted` tells whether it was allowed before.
- The result is a snapshot. Notes change outside the page, so query again when the page becomes visible (`page.onActivity(active => active && run())`) and offer a Refresh button. Do not poll on a timer.
- A very large workspace returns `too_large`; pass a narrower `from`. Respect `total` versus `notes.length` and say when the list is cut off.
- Dates come back as `"YYYY-MM-DD"` strings and lists as arrays. Escape every value before putting it into HTML.
- Durable data stays in the notes. `localStorage` is only for UI preferences such as the chosen columns.
- No Node or Electron APIs, no CDN, remote fetch or WebSocket. The desktop preview blocks external requests.

## Verify

Open the page in Maek Note, choose Allow, and check that notes from several folders appear, that a filter and a sort change the rows, and that editing a note's frontmatter shows up after Refresh. If you cannot run the app, say so; do not claim the page was tested.
