# Backlinks

Notes link to each other with relative Markdown links (`[Plan](../projects/Plan.md)`).
The app keeps an index of those links. Under each note, a **Backlinks** section lists
the notes that link to it. When the app renames or moves a note, folder, database or
database row, it rewrites the links that would otherwise break.

## Model

- Only **forward links** exist, written in note bodies. Nothing is written into notes for backlinks.
- The index is a cache built from those links. It lives in `.maek/database.sqlite`
  in two tables, `link_sources` and `links` (see [DATABASE.md](../DATABASE.md)).
  Keys are workspace-relative paths with forward slashes, in NFC.
- Backlinks of B are the index rows whose target is B. They are read each time B is
  shown, so they are correct whenever the forward links are.

## What counts as a link

`src/main/backlinks/markdownLinks.ts` parses the body with markdown-it, so frontmatter,
code spans, code blocks and HTML never count. Ignored:

- external URLs and other `scheme:` links;
- bare `#fragment` links;
- links that leave the workspace.

`?query` and `#fragment` are dropped from targets. Images (`![](...)`) are indexed with
`embed = 1`: moves fix them, but they are never listed as backlinks. Self-links are not
listed either.

Sources and targets follow the All notes scope (`markdownWalk.ts`). Hidden folders,
`.maek`, heavy folders (such as `node_modules`), folders excluded in explorer settings,
and symlinks are skipped.

## Keeping the index current

| When                                                 | Work (`src/main/backlinks/backlinkService.ts`)                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace open (`WATCH_START`)                       | `reconcileWorkspaceBacklinks`: walk the notes, re-read only those whose mtime or size changed, drop notes that are gone. Runs in the background. `backlinks:status` tells the windows while it is queued or running; the Backlinks section shows "Updating…" meanwhile. Each run logs a `backlinks-reconcile` diagnostics record (ms, notes) |
| Watcher add / change (including the app's own saves) | `handleBacklinkFileEvent` → `reindexSource` for that note                                                                                                                                                                                                                                                                                    |
| Watcher delete                                       | Rows are kept for `DELETE_GRACE_MS` (1.5 s), then dropped. If an add with the same bytes arrives in that window, it is a move and the old path is dropped at once. If the file comes back (undo, restore), the rows stay                                                                                                                     |
| Folder added or removed as a whole                   | `handleBacklinkFolderEvent` handles each note inside                                                                                                                                                                                                                                                                                         |

All index work runs on the `runDatabaseOperation` queue, in order with database writes.

Measured on a 2,173-note copy of a real workspace: the first index takes 1.1 s and a
warm open 0.18 s, both in the background.

## Link rewriting on move

`updateLinksAfterMove(db, workspace, oldPath, newPath)` runs after the rename on disk:

1. **Target moved:** notes elsewhere that link to the moved item, found in the index
   (exact target, or prefix for folders), get the new relative href.
2. **Source moved:** the moved notes' own relative links are rewritten when their
   folder changed. Links between notes that moved together stay as they are.

Only the destination text changes; the rest of the file stays byte for byte. Fragments
and queries are kept. A bare `B.md` stays bare; otherwise the href is written the way
the `[[` picker writes it (`./` or `../`, encoded file names). Files are written with
`writeFileSafely` against the hash just read, with one retry on conflict.

Hooks:

| Operation                                                                 | Where                                 |
| ------------------------------------------------------------------------- | ------------------------------------- |
| Explorer rename, drag move, title rename, file undo                       | `FILE_MOVE` (`src/main/ipc/files.ts`) |
| Database row rename (table, kanban, calendar, timeline, popup, All notes) | `DB_RENAME_ROW`                       |
| Database rename (folder)                                                  | `DB_RENAME`                           |

Results carry `linksUpdated: { files, links }`. The renderer
(`features/editor/services/linkUpdates.ts`, `useLinkUpdateReporter`) saves open notes
before a move, reloads clean tabs that were rewritten after the paths are rebased, and
shows "Updated links in N notes". Undoing a move moves the item back, and the same
rewrite runs in reverse.

Out of scope: moves made outside the app (Finder, git). The index treats them as moves,
but other notes' links are not rewritten and keep pointing at the old path.

## Missing links

Deleting a note does not touch links to it. In the editor, a note link whose target can no longer
be opened is dimmed with a dashed underline, and clicking it shows `Note not found`. Nothing is
written to the note: when the file comes back (undo, restore from Trash, a new note with that
name), the link looks normal again.

- `extensions/missing-note-links.ts`: decorations only (`maek-note-link-missing`), mapped through edits.
- `hooks/useMissingNoteLinks.ts`: 300 ms after a document change or any file tree batch, checks
  every link target of the open note with `pathsExist(paths, { match: 'openable' })`. That asks the
  file system, so on macOS a wrong-case or NFD/NFC-different name that still opens is not marked.
- `utils/noteLinkTargets.ts`: resolves hrefs like the click handler. URLs, `scheme:` links, bare
  `#fragment` links and paths outside the workspace are never marked.
- A click that fails says `Note not found` when the target is gone and `Couldn't open this link`
  otherwise (a plain folder, for example).

Tests: `node --test tests/unit/missing-note-links.test.mjs`.

## UI

`features/editor/components/backlinks/BacklinksSection.tsx` holds the list and
`useNoteBacklinks`. `EditorPaneHost` (in `Editor.tsx`) loads the list once and shares it
between the file header and the section.

- **Header count**: `TitleBar` shows "N backlinks" next to "N properties". Hidden when
  nothing links here. Clicking it expands the list and scrolls to it. When the header
  is 560px wide or less, both buttons show only the icon and the count (container query
  on `.file-header`).
- **Section**: passed to `EditorPane` as `footer`, below the note body inside the scroll
  area. The body still fills the pane, so clicking below a short note focuses the editor.

- A collapsible header "Backlinks N".
- Each source shows its title, folder, and up to three snippets (the plain text of
  each linking line).
- Click opens the note in preview; double-click pins it.
- The list reloads on `backlinks:changed` (debounced 200 ms).

## IPC

| Channel             | Direction           | Payload                                                                           |
| ------------------- | ------------------- | --------------------------------------------------------------------------------- |
| `backlinks:get`     | R → M               | `{ workspacePath, path }` → `{ items: { sourcePath, relativePath, snippets }[] }` |
| `backlinks:changed` | M → R (all windows) | `{ workspacePath, targets }`                                                      |
| `backlinks:status`  | M → R (all windows) | `{ workspacePath, updating }`                                                     |

## Tests

`node --test tests/unit/backlinks.test.mjs` covers:

- the extractor cases;
- the index and reconcile;
- B renamed, moved and deleted;
- A renamed, moved, deleted (grace window and undo), and moved outside the app;
- folder moves and undo;
- database row and folder renames.

Backlink reconciliation and folder event scans have no note or entry cap. The
workspace is listed before any row changes, so a failed listing preserves the
existing index. Folder-add scan failures are logged rather than treated as empty
folders. HTML page queries keep their own bounded scan policy.
