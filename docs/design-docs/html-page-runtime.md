# HTML Page Runtime Design

> Status: Active, implemented 2026-10-21. Code: `src/main/preview/customPages/`.
> How it behaves for the user: [HTML Preview](../features/html-preview.md).

## Background

Maek Note shows the `.html` files of a workspace through the `maek-preview://` protocol. That used to
be read-only. Dashboards and trackers, most of them written by an AI agent, need their buttons to
change values in JSON, CSV or Markdown files. Without a way to save, such pages fell back on
downloads, on copying to the clipboard, or on a `serve.py` next to the page. None of those work inside
the app, because a preview may not send requests to the outside.

This document defines how an HTML page reads and writes workspace files safely. A web version of
Maek Note follows the same rules, so one folder of pages gives the same result in both.

## Decisions

1. **No separate server.** The main process answers the page API in the handler of the existing
   `maek-preview://` protocol. There is no port, no process lifetime and no runtime to install.
2. **App logic in the page, file safety in the app.** The JavaScript of the page decides what to show
   and compute. The app only checks paths, detects version conflicts, keeps backups and saves
   atomically. Code from the workspace never runs in the main process.
3. **Two modes.** A page that declares its files in a manifest saves without asking. A page without a
   manifest may save text files in its own folder, after the user has allowed it once.
4. **One origin per page.** Pages do not share windows, storage or the right to save.

## Page modes

| Situation                                                        | Mode     |
| ---------------------------------------------------------------- | -------- |
| `<page>.maek.json` names this page as its entry                  | manifest |
| `<page>.maek.json` names another entry                           | error    |
| `maek.page.json` in the same folder names this page as its entry | manifest |
| `maek.page.json` in the same folder names another HTML file      | free     |
| No manifest                                                      | free     |

### Manifest

```json
{
  "schemaVersion": 1,
  "id": "routines",
  "title": "Routine dashboard",
  "entry": "routine-dashboard.html",
  "assetsRoot": ".",
  "resources": {
    "definition": {
      "path": "routine-workflow/routines.json",
      "format": "json",
      "access": "read-write",
      "maxBytes": 2000000,
      "backup": { "keep": 20 }
    }
  }
}
```

- `id`: `^[a-z0-9][a-z0-9-]{0,63}$`. `title`: 1 to 120 characters.
- Paths are relative to the folder of the manifest. Absolute paths, `..`, backslashes and `.maek` are
  rejected.
- Resource names: `^[a-z][a-z0-9-]{0,63}$`, at most 64 of them.
- `format`: `json` or `text`. `access`: `read` (default) or `read-write`.
- `maxBytes`: 1 MiB by default, 8 MiB at most. `backup.keep`: 20 by default, 100 at most.
- A resource must be a regular file when the page is mounted. Symlinks are rejected.
- The manifest itself is never served as a page file (404).

## URL and origin

```text
maek-preview://p-<page hash>/_pages/<mount>/<path inside the workspace>
Example: maek-preview://p-3fa1…/_pages/k3f…/005_Routines/routine-dashboard.html
```

- **Host**: `p-` plus the first 32 hex digits of `sha256(real workspace path + "\0" + page path)`. A
  page keeps its origin across restarts, so its `localStorage` survives. Another page has another
  origin and cannot reach its window or storage. A custom protocol needs no host name lookup, and it
  counts as a secure context (`secure: true`).
- **Mount**: a 192-bit random number, held in memory only and released when the tab closes. A mount
  answers only requests from the host of its own page. Otherwise a page could load a mount under a
  different host and read the storage of that origin.
- **Path**: follows the layout of the workspace, so relative URLs (`../shared/style.css`) resolve as
  they do on disk. Existing pages choose their mode with
  `location.pathname.startsWith("/_pages/")`, so the `/_pages/` prefix must stay.
- **`_api`**: the first `_api` segment of a path is the API. The files it addresses are relative to the
  folder before that segment. An HTML file inside a folder named `_api` cannot be opened.
- Another HTML file reached through a link inside a mount uses the rights of the same mount.
- **Checking the sender**: Electron does not pass `Origin`, `Sec-Fetch-Site` or `Referer` to protocol
  handlers (tested with Electron 39). What stops a save from another page is that only the page and the
  app window know the mount id, and that a mount is tied to one host. If those headers do arrive,
  writes from another origin are refused. API responses carry no `Access-Control-Allow-Origin`, so
  another origin cannot read them.

## Page API

| Request                                                                            | Mode     | Response                                                         |
| ---------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------- |
| `GET _api/health`                                                                  | both     | `{ ok, apiVersion: 1, mode, pageId, writable, granted }`         |
| `GET _api/resources/<name>`                                                        | manifest | the file, with `ETag`                                            |
| `PUT _api/resources/<name>` `{ baseVersion, content }`                             | manifest | `{ ok, versions: { <name>: v } }`                                |
| `GET _api/files/<path>`                                                            | free     | the file, with `ETag`. Text is always `text/plain`               |
| `PUT _api/files/<path>` `{ baseVersion \| null, content }`                         | free     | `{ ok, versions: { <path>: v } }`                                |
| `POST _api/transaction` `{ writes: [{ resource \| path, baseVersion, content }] }` | both     | the keys of `versions` are resource names or the requested paths |
| `GET _api/page.js`                                                                 | both     | the authoring helper (below)                                     |

Notes, links and opening files have their own requests; see
[HTML Preview](../features/html-preview.md#querying-notes).

Errors are `{ error, message, reason? }`:

| Status | `error`                                                       |
| ------ | ------------------------------------------------------------- |
| 400    | `bad_request` (invalid path, symlink, not a regular file)     |
| 403    | `forbidden`, `out_of_scope`, `permission_denied`, `read_only` |
| 404    | `not_found`, `mount_not_found`, `resource_not_found`          |
| 409    | `conflict` (`reason`: `changed` or `deleted`)                 |
| 413    | `too_large`                                                   |
| 415    | `unsupported_format`                                          |
| 422    | `invalid_json`, `invalid_text`                                |

## Write rules

- **Version**: `"sha256-<hex>"`. If the `baseVersion` of a save differs from the version on disk, the
  answer is 409. There is no forced overwrite. `baseVersion: null` creates a file, and only if it does
  not exist (atomically, through a hard link; the parent folder must exist). Manifest resources are
  never created.
- **JSON**: a value is written as `JSON.stringify(value, null, 2) + "\n"`. A string is checked to be
  valid JSON and written as it is.
- **Text**: the UTF-8 string as it is. If the original began with a UTF-8 byte order mark and the new
  content does not, the mark is added back. (`Response.text()` removes it, and Excel relies on it to
  recognize UTF-8.)
- **Reach of a free page**: its folder and everything below. A page in the workspace root reaches the
  whole workspace.
- **Refused for free pages**: anything outside that reach (`out_of_scope`); `.maek`, paths excluded in
  the explorer, paths that go through a symlink, `maek.page.json`, `*.maek.json` and
  `.maek-database.json` (`forbidden`).
- **Formats of free pages**: `.json`, `.html .htm .csv .tsv .md .markdown .txt .yaml .yml`, up to 8 MiB
  per file.
- **Transaction**: at most 16 writes, no file twice. Inside a lock for the workspace: check every
  version, write temporary files, back up the originals, replace them, and on failure restore what was
  replaced and delete what was created.
- **Backups**: `.maek/custom-page-backups/<id>/<resource>/` for manifest pages,
  `.maek/custom-page-backups/files/<path>/` for free pages. File names are `<ms>-<uuid><ext>`, and only
  the newest N are kept.

## Permission flow (free pages)

```text
page sends PUT ──> allowed before? ── yes ──> save
                        │ no
                        v
     pending request (one per mount, up to 60 s, outside the workspace lock)
                        │ main → renderer IPC
                        v
          banner above the preview: [Allow] [Deny]
                        │ renderer → main IPC
                        v
  Allow: record it, then save
  Deny: this mount stays denied
  Timeout or closed tab: 403 permission_denied
```

- Only the IPC of the app window can answer. A page has no access to IPC, so it cannot allow itself,
  and the banner ignores `postMessage` from the frame.
- One Allow also releases waiting requests from other mounts of the same page (other panes). Allowing
  from the toolbar lifts an earlier denial.
- Approvals are stored on the device, in
  `<userData>/.maek/custom-page-grants/<SHA-256 of the real workspace path>.json`:
  `{ "version": 2, "root": "<real path>", "pages": { "<page path>": { "grantedAt": <ms> } }, "reads": {} }`.
  Saving and reading notes are separate rights. The main process owns the store and passes it to the
  host, so the preview and pages opened in an external browser share one instance.
- A `.maek/custom-page-grants.json` inside a workspace is neither read nor migrated. Moving or renaming
  a page in the app moves its record, and deleting the page there removes it. A change to the HTML
  keeps the approval. A folder renamed outside the app (in Finder, for example) is not followed, so its
  pages ask again.
- Manifest pages never ask.
- Records are validated against the schema, the version and the real workspace path. Changes to one
  workspace are applied one after another, written to a temporary file with mode 0600 and renamed. If
  writing fails, the request is not completed as allowed.
- The app's own `.maek` folder stays protected even if a parent folder is opened as a workspace, and a
  mount inside it is refused. This keeps workspace files from forging an approval. It does not protect
  against a malicious process that already runs as the same user.

## Self-save

A mount remembers the hashes of the last 20 versions of its own HTML that it saved. When the open HTML
file changes, the renderer asks the main process whether the current file is one of those (the main
process hashes the file and compares). If it is, the page keeps running and a "new version" banner
offers **Reload**. A change from any other program reloads the page right away.

## Authoring helper

`_api/page.js` is a small script around the API. A page loads it with
`<script src="_api/page.js"></script>`, with the same relative path at any folder depth. It handles
versions, 409 conflicts, denied permission, new files and grouped saves in one way, so generated pages
are less likely to ignore an error and look as if they had saved. Outside the app the script does not
exist, so a page first checks for `window.MaekPage`. The API stays identical to the web version.

## Network

Previews may not send http or ws requests to the outside (`onBeforeRequest`). The web version lets free
pages use CDNs and external APIs, so a page that needs them behaves differently here. See
[HTML Preview](../features/html-preview.md#difference-from-the-web-version).

## Alternatives considered

| Alternative                                              | Why not                                                                                                       |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Start a server like `serve.py` for each page             | Ports, processes, an installed runtime, logs, and arbitrary code execution                                    |
| Run the server of the web version inside the app         | A second file watcher, SQLite and index, plus ports and lifetimes                                             |
| Run server code supplied by the page in the main process | Workspace code would get file access                                                                          |
| Let every HTML file write without asking                 | Opening a downloaded page could change files, and pages could spread by writing other HTML files              |
| One origin per workspace                                 | A page without permission could save through the window of a page that has it (reproduced in the web version) |

## Compatibility with the web version

- Same manifests, `_api` routes, error codes and backup locations.
- Different: the answer to a permission request (IPC here, HTTP on the app's origin there), where
  approvals are stored, external network access, and the form of the origin.
- Both implementations run the same fixtures and expected answers (contract tests), in
  `tests/fixtures/custom-pages/`.

## Document path boundary enforcement

Page document paths use `workspaceTarget` for free files and manifest resources.
It rejects parent symlinks and case variants of protected metadata names. Internal
manifest discovery and backup writes use their existing workspace-containment
checks rather than the page document policy. Every document reference carries a
required validator, rerun before reads, preparation and commit; mounts do not cache
path authorization. Normal manifest automatic writes remain supported.

The shared Markdown walker checks the real starting directory and each ancestor
through `fs/workspacePath.ts`. Query refresh also validates files before using
cached results. Filesystem checks and subsequent I/O are separate operations;
concurrent replacement by another local process is not made atomic by rechecking.
