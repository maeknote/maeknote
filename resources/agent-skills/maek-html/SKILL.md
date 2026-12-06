---
name: maek-html
description: Create or edit interactive HTML tools for Maek Note that read and save local workspace files through the MaekPage API. Also connects an HTML made in another tool to that API.
metadata:
  maek-page-api: "1"
  skill-version: "1.2.0"
  display-name: "HTML tools"
  request-starter: "Use the /maek-html skill to build the following:"
  request-hint: "a habit tracker with a weekly view"
---

# Maek HTML

Formula: local HTML + `_api/page.js` + `MaekPage.connect()` + read → edit → save.
This is the page API v1 authoring contract. Use it directly; do not search for app internals.
Follow the destination workspace's instructions and design guide.

- Exact signatures: read `page.d.ts` in this folder.
- Manifest pages, direct fetch, limits: read `reference.md`.
- Working starter: copy `templates/index.html` and `templates/data.json`.

## Default: free page

Put the HTML and its data in the intended workspace folder. No manifest or server is needed.
Seed new data files next to the HTML; keep existing files and their schemas.
Open the HTML in Maek Note. Opening a plain file in a browser does not provide this API.

```html
<script src="_api/page.js"></script>
<script type="module">
  if (!window.MaekPage) throw new Error('Open this page in Maek Note.');
  const page = await MaekPage.connect();
  const doc = await page.json('data.json'); // Seed file: { "count": 0 }
  // On a UI action: doc.value.count += 1; await doc.save();
</script>
```

## API formulas

```js
const page = await MaekPage.connect();
const json = await page.json('data.json'); // doc.value is a JSON value
const text = await page.text('notes.md');  // doc.value is a string; also CSV/TSV/YAML/HTML
json.value.count += 1;
text.value = '# Updated\n';
await json.save();                        // updates doc.version after success
await page.saveAll([json, text]);          // all or nothing
await page.create('logs/today.json', { done: true }); // must not exist yet
await json.reload();                      // replaces value AND version with the disk contents
const { notes } = await page.query({ where: { status: 'active' } }); // read-only, whole workspace
const { backlinks } = await page.links('projects/plan.md');           // read-only, link index
await page.openNote('projects/plan.md');                               // open it in a Maek Note tab
```

`page.query()`, `page.links()` and `page.linkGraph()` read note frontmatter and links across the workspace and ask the user once. For dashboards and note browsers, use the `maek-dataview` skill; for link graphs, `maek-graph`. `page.openNote()` needs no permission; call it from a click.

## Rules

- Paths are relative to the HTML folder. A free page reads and writes HTML, JSON, CSV, TSV, Markdown, text and YAML files in that folder and below, up to 8 MiB each. No parent or sibling folders, symlinks, app metadata or ignored folders.
- The first save of a free page waits for the app's Allow / Deny prompt. Use `page.writable` to decide whether saving is possible at all. Do not disable the first save because `page.granted === false`. A page cannot grant itself permission.
- Versions are carried by the helper. On `MaekPage.Conflict` (HTTP 409) keep the unsaved edits and offer an explicit reload or merge. Never retry a stale overwrite. `doc.reload()` discards the in-memory value, so keep the edits first.
- Show every error. Show success only after the awaited save resolves. Disable the save action while a save is pending.
- Durable data goes in files. `localStorage` is for UI preferences only.
- Local videos such as `<video src="./clip.mp4" controls>` stream from the page’s workspace assets and support seeking.
- No Node or Electron APIs, no `file://`, no CDN, remote fetch or WebSocket. The desktop preview blocks external requests, so bundle assets locally.

## Adopt an existing HTML

Use this when the HTML came from another tool (a chat artifact, a downloaded page) and has no `_api/page.js`.

1. Put the file in the workspace folder where its data should live.
2. Add `<script src="_api/page.js"></script>` before your module script and guard with `if (!window.MaekPage)`.
3. Replace each persistence path with files: download buttons, clipboard export, `localStorage` data, `window.storage` calls. Use `page.json()` / `page.text()` to load, `doc.save()` to save. Seed the data file with the page's current default data.
4. Leave the layout and styling as they are. Change only loading and saving.
5. Remove CDN scripts, remote fonts and remote fetches, or replace them with local copies.
6. Tell the user to open the file in Maek Note and to Allow the first save.

## Verify

Open through the Maek runtime: read → edit → save → reopen, and confirm the data file changed. Check a denied save and a stale-file conflict without overwriting newer data. If you cannot run the app, say so; do not claim persistence was tested.
