# HTML Preview

Maek Note renders `.html` and `.htm` files as interactive workspace-scoped documents.

The app UI uses the separate `maek-app://ui/index.html` origin. Main-process file authority protects
app data and runtime bundles from both the UI's file APIs and HTML resources, including when an ancestor
folder is selected as a workspace. See [Renderer File Authority](../design-docs/renderer-file-authority.md).

## Runtime Model

Opening an HTML preview mounts the page in the main process and loads it in a sandboxed iframe
from the app-owned `maek-preview://` protocol:

```txt
maek-preview://p-<page hash>/_pages/<mount>/<path-inside-workspace>
```

- **Page origin**: `p-` + the first 32 hex of `sha256(workspace real path + "\0" + page path)`.
  Each page has its own origin, so pages cannot reach each other's window or storage, and the same
  page keeps its `localStorage` across app restarts.
- **Mount**: 192 random bits, held in memory while the preview is open. A mount only answers on
  its own page origin. Links to other HTML files inside the mount reuse the same mount.
- Paths follow the workspace layout, so relative URLs (`../shared/style.css`) resolve as before.
  Root-absolute URLs (`/style.css`) no longer resolve to the workspace root.

Every request is checked with `realpath`, so `../` traversal and symlink escapes cannot read
outside the active workspace. `.maek` and page manifests (`maek.page.json`, `*.maek.json`) are
never served as page files.

The runtime lives in `src/main/preview/customPages/` and has no Electron imports. The rules are in
[HTML Page Runtime Design](../design-docs/html-page-runtime.md).

## Supported

- Inline scripts and styles
- Local workspace CSS and JavaScript
- Local module scripts
- Local images, SVG, fonts, media, JSON, CSV, PDF, and WASM assets
- Local media in tags such as `<video src="./clip.mp4" controls>` stream by byte range, including open-ended seek requests
- `fetch("./data.json")` and other same-workspace fetches
- Web Workers loaded from workspace files
- Same-workspace HTML navigation (relative links)
- Browser storage per page origin, kept across restarts
- Downloads started by the page (`allow-downloads`)
- Fullscreen (`allow="fullscreen"` on the iframe), for presentation pages such as `maek-slides`
- Saving workspace files through the page API (see below)

## Blocked

- `file://` direct access
- Files outside the active workspace
- Symlink escapes outside the active workspace
- External scripts, styles, images, fetches, websockets, and other remote subresources
- Electron and Node APIs
- Writing `.maek`, manifests, `.maek-database.json`, ignored folders (`node_modules`, …), symlinks,
  or files outside a free page's folder

## Saving Files

Pages can save workspace files through a small API under `_api` (any folder depth):

| Request                           | Mode                    |
| --------------------------------- | ----------------------- |
| `GET _api/health`                 | both                    |
| `GET`/`PUT _api/resources/<name>` | manifest                |
| `GET`/`PUT _api/files/<path>`     | free                    |
| `POST _api/transaction`           | both                    |
| `GET _api/page.js`                | both (authoring helper) |

- **Manifest pages** declare their files in `<page>.maek.json` or a folder `maek.page.json` and
  save without asking.
- **Free pages** (no manifest) edit HTML, JSON, CSV, TSV, Markdown, text and YAML files in their own
  folder and below. The first save waits for the user: a banner above the preview asks
  **Allow** / **Deny**. The decision travels over IPC only, so a page cannot allow itself. Allowed
  pages are recorded in the device's app data directory (see Local approval storage below); the record
  follows in-app moves and renames and is removed when the page is deleted in the app. Renames done
  in Finder are not tracked.
- Every save checks the version the page read (`baseVersion`) and fails with `409` if the file
  changed. Originals are backed up under `.maek/custom-page-backups/`.
- HTML files outside the current workspace stay view-only (`read_only`).
- Electron does not pass `Origin` to protocol handlers, so the guard against other pages is that
  a mount id is known only to its own page and the app window.

Pages load the helper with `<script src="_api/page.js"></script>` and should check
`window.MaekPage` first, since the script does not exist outside Maek:

```js
const page = await MaekPage.connect()
const data = await page.json('data.json') // { value, version, save() }
data.value.count += 1
await data.save() // throws MaekPage.Conflict on 409; call error.latest() and retry
await page.saveAll([data, await page.text('table.csv')])
await page.create('logs/today.json', { done: true })
```

When a page saves its own HTML file, its tab keeps running and shows a **Reload** banner instead of
reloading. Changes from other apps still reload the preview right away.

Contract tests: `node --test tests/unit/custom-page-runtime.test.mjs` (cases in `tests/fixtures/custom-pages/contract.json`,
shared with the web version).

### Difference from the web version

The web version lets free pages use CDNs and external APIs. This app keeps blocking every external
http(s) and ws(s) request from previews, so a page that depends on remote scripts or APIs behaves
differently here.

## Querying Notes

`page.query({ from, where, sort, limit })` (`POST _api/query`) returns notes **with YAML frontmatter** from the whole workspace, or from `from` and its subfolders: `{ notes: [{ path, title, mtime, frontmatter }], total, scanned, keys }`. It is read-only. Conditions: a value (equality; on a list "contains"; `null` = missing), `eq`, `ne`, `in`, `has`, `exists`, `gt`/`gte`/`lt`/`lte`, `startsWith`, `contains`, `words` (every whitespace-separated word appears, in any order; the rule search boxes use, see [search.md](./search.md)); `file.path`, `file.name`, `file.folder` and `file.mtime` address the note itself. Types are in the skill's `page.d.ts`.

- **Permission**: the first query asks once with a banner ("wants to read the properties … It cannot change them"). The answer is a **read grant**, stored as `reads` in the device-local approval record, separate from the save grant. A denial sticks to the mount. Locking a page from the toolbar also removes its read grant. Pages outside a workspace get `read_only`.
- **No index**: `src/main/preview/customPages/noteQuery.ts` walks the folder on each query and re-reads only Markdown files whose size or mtime changed; parsed frontmatter stays in memory per workspace. Nothing runs until a page queries. Measured on a 107k-file workspace with 2,272 notes (398 with frontmatter): 337 ms for the first query, 52 ms after.
- **Never scanned**: hidden folders, `.maek`, heavy folders (`HEAVY_DIRECTORY_NAMES`), folders excluded in explorer settings, symlinks. `from` cannot leave the workspace. Above 300,000 directory entries or 20,000 notes the query returns `too_large`.
- Dates come back as `YYYY-MM-DD` strings. The `maek-dataview` skill builds pages on this API and ships a notes browser template.

## Links, Graph and Opening Notes

These read the backlink index ([backlinks.md](./backlinks.md)) under the same read grant as `page.query()`:

| Helper                                     | Request                | Returns                                                                                                                 |
| ------------------------------------------ | ---------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `page.links(path)`                         | `GET _api/links?path=` | `{ path, outgoing: [{ path, title, kind, lines }], backlinks: [{ path, title, snippets }] }`                            |
| `page.linkGraph({ from, include, limit })` | `POST _api/link-graph` | `{ nodes: [{ path, title, folder, kind, outgoing, backlinks }], edges: [{ source, target, count }], total, truncated }` |
| `page.openNote(path, mode?)`               | `POST _api/open`       | Opens the file in a tab of the window that shows the page                                                               |

- `kind` is `note`, `file`, `folder` (databases too) or `missing`. `linkGraph` includes orphan notes and, by default, missing targets but not files (`include: { missing, files }`). `limit` keeps the most connected nodes (default 2000, max 10000).
- Images are never links here, and self-links are dropped.
- Hidden, ignored and excluded paths never appear.
- `page.openNote` needs no grant: it reveals nothing to the page. It accepts existing visible workspace files only, at most one per 300 ms per page (`too_many_requests`). The renderer opens it only while the window has focus.
- The host gets these as options (`links`, `openNote`) from `src/main/preview/htmlPages.ts`, so the runtime keeps no Electron or SQLite imports. Without them the routes answer `unsupported` (501).
- The `maek-graph` skill builds a graph page on this API (`templates/graph.html`). On a 2,173-note workspace it draws all 2,179 nodes and settles in under 2 s.

## External Links

HTTP, HTTPS, `mailto:`, and `tel:` navigations are not opened inside Maek Note. They are handed to
the operating system through Electron's `shell.openExternal`, so they open in the user's default
browser or app.

Remote subresources remain blocked. For example, this opens externally when clicked:

```html
<a href="https://example.com">Open site</a>
```

This is blocked as a remote subresource:

```html
<script src="https://cdn.example.com/chart.js"></script>
```

## Toolbar

HTML previews provide:

- Back / forward navigation for same-preview history
- Reload preview
- Lock / unlock saving (free pages in the workspace)
- **Connect to the Maek API** icon (Plug) (free pages that never loaded `_api/page.js`, see below)
- Open as Code
- Open in Default Browser

### Connect to the Maek API icon

A free page in the workspace that never requested `_api/page.js` does not use the page API, so it
cannot read or save workspace files. Shortly after it loads (checked at 1 s and 4 s, since scripts
can be added late) the header shows an icon-only plug button. Its tooltip carries the meaning
("Connect this page to the Maek API so it can read and write your notes and files, like an AI agent can. Click to copy a prompt for your AI."). Connecting is what unlocks the page API: the page can read and edit workspace files (Markdown, JSON, CSV, YAML, text) with conflict checks and backups, so it works as a real tool, and AI agents work on the same files. The tooltip opts into wrapping with `data-tooltip-wrap`; other tooltips stay one
line. Clicking copies a prompt that names the page and
carries the `maek-html` skill, switches the icon to a check (tooltip **Copied**) for two seconds and shows a toast. The app never edits the page itself. Detection is the host's
per-mount `helperRequested` flag, exposed as `pageApiRequested` in `customPage:state`. Manifest pages
and pages outside a workspace never show it.

When opened as code, the same file is rendered by the text/code preview. The toolbar in that mode
allows switching back to the rendered HTML preview.

Rendered HTML sources are not cached by the preview-source hook, so reloads and preview nonce
invalidations always mount the page again. The previous mount is released shortly after the
preview stops showing it.

## Fixture

The fixture suite lives at:

```txt
docs/references/html-preview-fixtures/index.html
```

It exercises local CSS, classic JavaScript, module JavaScript, fetch, workers, workspace navigation,
and blocked remote image loading.

## Header Actions and Activity

- The HTML toolbar lives in the shared 32px file header (`FileHeaderActions`):
  Back, Forward, Reload, Allow saving (lock), Open as Code and Open in
  Browser. These actions use borderless `icon-button` controls with transparent
  backgrounds at rest. A status chip appears for pages outside the workspace, free pages
  with saving allowed, or an error. Manifest pages have no routine status chip. The
  permission request and "saved a new version of itself" notices stay under
  the header and appear only when needed.
- Activity prelude (`main/preview/customPages/activity.ts`) is injected at the
  start of `<head>` of every served HTML document. The renderer posts
  `{ type: 'maek:preview-activity', active }` on load, on ready, on window
  visibility change and when `PreviewPane`'s `isActive` changes. While inactive
  or while the window is hidden only recurring _function_ `setInterval`
  callbacks are skipped; `setTimeout`, string intervals, animation frames,
  network, saving and permissions are unchanged. Pages receive a
  `maek:preview-activity` window event. Top-level (standalone) pages are
  untouched. Tests: `node --test tests/unit/preview-activity.test.mjs`.

## Standalone browser page API

A page can also run in an external browser with the page API. The main process side
(`src/main/preview/customPages/browserServer.ts`, channel `customPage:openBrowser`) is in
place and tested, but no button starts it at the moment. **Open in Browser** in the header
opens the original file in its default app, without the page API.

Starting a page this way creates a dedicated `http://127.0.0.1:<ephemeral-port>` origin
for that page and a random `/_pages/<mount>/...` URL. The existing `_api/page.js`,
free/manifest document API, version conflicts, backups and workspace/page grants
are reused. Embedded navigation/activity scripts are not injected into the
standalone transport; the browser keeps its own navigation and timers.

The loopback listener checks the exact Host, rejects cross-site/foreign Origin
requests, requires its own Origin for writes and exposes no CORS. Pages get
separate ports, so browser storage is isolated per external runtime. Reopening
creates a new browser origin; persistent save grants remain keyed by the actual
workspace/page. Files outside a workspace remain read-only.

The app shows an External browser pages strip for first-save Allow/Deny,
allow/lock saving and **Stop**. Closing the embedded preview does not stop the
external page. Stop, workspace switch, owning app-window close or app exit
cancels pending permissions, unmounts the page and closes all server connections.
Closing a browser tab alone does not stop the server; use Stop in the app.
There are at most eight external runtimes per app window. Addresses stop working
when their owning runtime ends and are not permanent share links.

Validation: `node --test tests/unit/browser-page-server.test.mjs` uses real HTTP
requests to check API reads/writes, permission, stale versions, origin/Host
isolation, owner isolation and server shutdown. The existing
`node --test tests/unit/custom-page-runtime.test.mjs` remains applicable to both transports' shared host.

## Page path validation

Document API targets reject symlinks in every path component, including manifest
resource parents. Protection for `.maek`, page manifests and database manifests
also checks case variants without changing the spelling of ordinary file paths.
Manifest automatic saving and free-page permission prompts are unchanged.

Note queries validate the starting folder as well as discovered entries. A `from`
folder cannot use a symlink to leave the workspace or bypass hidden/excluded-folder
rules. Cached notes are checked again before use. The same host enforces these
rules for embedded previews and loopback browser pages.

Page document targets are revalidated before reads and transaction commits. These
checks do not provide atomic protection against another local process replacing
an ancestor between filesystem validation and I/O. App-managed metadata and
backup writes remain separate from page-supplied document paths.

## External link confirmation

Links opened from the in-app preview, including script `window.open` calls and
external frame navigations, use the main process's external-link confirmation.
The native dialog shows the requested URL before opening it and explains that
information in the URL may be sent to the destination. Choosing **Open** with
**Don't ask again for external links** checked persists an app-wide preference on
this device. Cancel does not change that preference. Settings → General →
**Confirm before opening external links** restores the dialog.

Only the existing `http`, `https`, `mailto` and `tel` schemes are supported.
Requests arriving while a confirmation dialog is pending are ignored rather
than queued or approved with the displayed URL. After confirmation is disabled,
normal script-driven link opening remains available. This is a consent notice,
not a guarantee against a trusted page sending data in a URL.

The explicit **Open in browser** command for a locally hosted HTML page keeps
its existing behavior. Once a page runs in an external browser, that browser
controls its navigation; Maek Note cannot apply its dialog to those links.

## Local approval storage

The main process owns a `CustomPageGrants` instance under
`<userData>/.maek/custom-page-grants/`. Each canonical workspace path gets its own
SHA-256-named JSON file, with separate `pages` (save) and `reads` (workspace note
read) records keyed by page-relative path. Embedded and external-browser runtimes
share this store. Approvals survive app restarts and ordinary HTML edits. In-app
moves and deletes update the records; locking a free page revokes both grants.

Workspace `.maek/custom-page-grants.json` files are ignored, including files from
older app versions. They are neither automatically migrated nor modified. After
this change, previously allowed pages ask again the next time they request save
or note-read permission. Copying a workspace or opening it with a different app
profile requires a new approval. Manifest resource automatic saving is unchanged.

Records are schema-validated and checked against the canonical workspace path.
Missing or invalid app records grant nothing. A successful Allow response waits
for the atomic record write; persistence failures leave the request unapproved.
Per-workspace changes are serialized. New directories use mode 0700 and files
use 0600 where the OS supports these permissions.

The reserved `.maek` path and a mount-root check keep the store unavailable to
HTML even if an ancestor of app data is used as a workspace. There is no page API
or general settings API for importing or rewriting the approval registry. This
separates imported workspace content from local user decisions; it does not
prevent a malicious process already running with the same OS user permissions
from changing the app's own data.
