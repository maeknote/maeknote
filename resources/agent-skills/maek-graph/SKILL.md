---
name: maek-graph
description: Build HTML pages that draw a Maek Note workspace's notes and the links between them as an interactive graph, like Obsidian's graph view. Ships a small, plain graph page that is easy to recolor, filter and extend.
metadata:
  maek-page-api: "1"
  skill-version: "1.0.0"
  display-name: "Graph"
  request-starter: "Use the /maek-graph skill to build the following:"
  request-hint: "a graph of my project notes, colored by status"
---

# Maek Graph

Formula: an HTML page in the workspace + `_api/page.js` + `MaekPage.connect()` + `page.linkGraph()` → canvas.
The links come from the app's link index: every `[text](path)` link written in a note. The index is read-only, and the app keeps it current.

- Exact types: `page.d.ts` in this folder (`MaekLinkGraph`, `MaekLinkGraphQuery`, `MaekNoteLinks`).
- Ready page: copy `templates/graph.html` into the workspace (for example `Graph.html` at the root). It has no dependencies. Change it rather than starting over.

## API

```js
const page = await MaekPage.connect();
const { nodes, edges, total, truncated } = await page.linkGraph({
  from: 'projects',                        // optional folder of source notes; default: whole workspace
  include: { missing: true, files: false }, // links to absent notes; PDFs, images, databases
  limit: 2000                               // most connected nodes kept (max 10000)
});
// nodes: [{ path, title, folder, kind: 'note'|'file'|'folder'|'missing', outgoing, backlinks }]
// edges: [{ source, target, count }]   ids are workspace-relative paths

const { outgoing, backlinks } = await page.links('projects/plan.md'); // one note, with snippets
await page.openNote('projects/plan.md');                             // open it in a Maek Note tab
const { notes } = await page.query({ where: { status: { exists: true } } }); // frontmatter, to join by path
```

- `linkGraph`, `links` and `query` share one read permission: the first call asks the user (Allow / Deny). On `MaekPage.PermissionDenied`, show a message. Do not retry in a loop.
- `openNote` needs no permission. Call it only from a click, at most once per 300 ms.
- Orphans (notes without links) are nodes too. Images are never edges. Self-links are dropped.

## The template

`templates/graph.html` is one canvas with a few controls:
- **Toolbar:** search, folder, Orphans, Missing, and refresh.
- **Zoom:** −, Fit and +.
- **Mouse:**
  - Hovering highlights a note and its neighbors.
  - Click opens the note.
  - Shift-click shows only that note and its neighbors; Esc goes back.
  - Drag a note to move it, or the background to pan; the wheel zooms.

It is built in sections. Change the one that matches the request:

| Section | What lives there |
|---|---|
| `CONFIG` | `from`, `colorBy` (`'none'`, `'folder'` or a frontmatter key), `sizeBy`, `showOrphans`, `showMissing`, `hide(node)`, `focusDepth`, `limit`, `forces`, `palette` |
| `load()` / `groupOf()` / `build()` | data: what is fetched, color groups, which nodes are kept |
| `tick()` | the force layout (repulsion, springs, gravity) |
| `draw()` | how nodes, edges and labels look |
| interaction | mouse, keyboard, toolbar |
| `:root` CSS variables | `--node`, `--edge`, `--accent`, panel colors; light and dark |

Keep the look plain unless asked: gray nodes, faint edges, one accent for hover.

## Recipes

1. **Color by status (or type, area…):** `CONFIG.colorBy = 'status'`. `groupOf()` joins `page.query()` results by path. Add a legend if there are more than three values.
2. **One folder:** `CONFIG.from = 'projects'`. The folder select does the same at runtime.
3. **Hide daily notes:** `CONFIG.hide = (node) => /^daily\//.test(node.path)`.
4. **Bigger hubs:** in `build()`, scale `r` by `node.backlinks + node.outgoing`.
5. **Local graph of one note on open:** set `focus` to its path before the first `fit()`, and `CONFIG.focusDepth = 2`.
6. **Backlink snippets panel:** on hover or click, call `page.links(node.path)` and list `backlinks[].snippets` in a side panel.
7. **Tags as nodes:** query `tags` with `page.query()`, add one node per tag and an edge from each note to its tags.

## Rules

- The result is a snapshot. Load again when the page becomes visible (`page.onActivity`) and from the refresh button. Do not poll.
- If `truncated` is true, say so (the template shows "showing N of M").
- Escape note titles before putting them into HTML. The template only draws on canvas.
- `localStorage` holds UI choices and node positions only.
- No Node or Electron APIs. No CDN, remote fetch or WebSocket: the desktop preview blocks external requests. Write any library code into the page.

## Verify

Open the page in Maek Note and choose Allow. Check these:
- Notes and links appear.
- Clicking a note opens it.
- Adding a link in a note shows a new edge after you switch back to the graph.

If you cannot run the app, say so; do not claim the page was tested.
