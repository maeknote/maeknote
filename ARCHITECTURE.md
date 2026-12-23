# Architecture

Maek Note is an Electron app without a server. Notes and files stay in the folder the user opened. The
app makes no calls to AI services and collects nothing. The only network access is the update check of
official builds, and links the user opens.

## Processes

```mermaid
flowchart LR
  subgraph Renderer["Renderer (React, no Node access)"]
    Sidebar
    Tabs["Tabs: editor, previews, databases"]
  end
  subgraph Page["HTML page (sandboxed frame, own origin)"]
    Script["Page script"]
  end
  subgraph Main["Main process"]
    Security["security/"] --> Handlers["ipc/ and features"]
    Host["preview/customPages/"]
  end
  Watcher["File watcher<br/>(one per workspace)"]
  Xlsx["Spreadsheet parser<br/>(one job at a time)"]
  Disk[("Workspace folder")]

  Tabs -- "window.api (typed IPC)" --> Security
  Sidebar -- "window.api (typed IPC)" --> Security
  Script -- "maek-preview:// page API" --> Host
  Handlers --> Disk
  Host --> Disk
  Watcher -- events --> Handlers
  Xlsx -- parsed sheet --> Handlers
  Disk -.-> Watcher
```

| Process            | Code                                    | Job                                                                                                                               |
| ------------------ | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Main               | `src/main/`                             | Files, indexes, permissions, windows, updates                                                                                     |
| Preload            | `src/preload/`                          | Hands `window.api` to the app's own document, and to nothing else                                                                 |
| Renderer           | `src/renderer/`                         | The interface. It asks the main process for every file                                                                            |
| File watcher       | `src/main/workers/fileWatcherWorker.ts` | Chokidar outside the main event loop. Windows on the same workspace share one, and it ends with its last window                   |
| Spreadsheet parser | `src/main/workers/xlsxPreviewWorker.ts` | Reads one `.xlsx` and exits, so a hostile or huge file cannot take the app down                                                   |
| HTML pages         | `src/main/preview/customPages/`         | Pages from the workspace run in a sandboxed frame. Each has its own origin, and saves files through an API that checks every path |

The main process treats a path from the renderer as a request, not as permission. What a window may
touch comes from the folder the user picked in a native dialog. See
[Renderer file authority](docs/design-docs/renderer-file-authority.md) and
[HTML page runtime](docs/design-docs/html-page-runtime.md).

### Main process

`src/main/index.ts` starts everything in order. The rest is grouped by job:

| Folder                         | Contents                                                                                                                     |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `ipc/`                         | Request handlers, one file per feature. The request and result types are in the file of the same name in `src/shared/types/` |
| `security/`                    | Which document may send which request, and which files it may read or write                                                  |
| `windows/`, `workspace/`       | App windows; known workspaces, scanning and watching                                                                         |
| `fs/`                          | Folder scan, watcher service, safe writes, move and copy checks, undo of deletes                                             |
| `maek/`                        | The `.maek` folder and databases: SQLite index, sync with the disk, manifests                                                |
| `backlinks/`                   | The link index, and rewriting links when a note moves                                                                        |
| `preview/`                     | Which view a file gets, media streams, the `maek-preview://` page host                                                       |
| `agentSkills/`                 | Installing the bundled skills into the folders coding agents read                                                            |
| `onboarding/`                  | The guide that comes with the first workspace                                                                                |
| `updater.ts`, `updateState.ts` | Updates of official builds                                                                                                   |

### Renderer

`src/renderer/features/` holds one folder per feature: `editor`, `explorer`, `database`, `spreadsheet`,
`search`, `settings`, `onboarding`, `updater`, and `design-studio` (development only). State lives in
Zustand stores next to the feature. Conventions are in [docs/FRONTEND.md](docs/FRONTEND.md).

## Data

The files are the source of truth. A note is Markdown with optional YAML frontmatter, a database is a
folder of notes, and images sit in an `assets/` folder next to the note that uses them.

### In the workspace: `.maek/`

| File                                                                 | Contents                                                                                     |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `config.json`                                                        | Name, version and creation date of the workspace                                             |
| `tabs.json`                                                          | Open tabs and splits                                                                         |
| `database.sqlite`                                                    | Index of database rows, views and links between notes ([docs/DATABASE.md](docs/DATABASE.md)) |
| `recentFiles.json`                                                   | When and how often a file was opened, for ranking search results                             |
| `editor-state.json`                                                  | Folded headings per note                                                                     |
| `explorer-settings.json`, `folder-appearance.json`, `favorites.json` | Excluded and hidden files, folder icons, favorites                                           |
| `custom-page-backups/`                                               | Earlier versions of files saved by HTML pages                                                |

Deleting `.maek/` loses these settings and backups, but no note. The index is built again on the next
start. JSON files are written through one queue per file and replaced atomically, so two windows or a
crash cannot leave half a file.

A database folder also has a `.maek-database.json` with its columns and views, so a database can be
copied, synced or edited by an agent without the index.

### On the device: the app's profile folder

`maeknote-app-config.json` (settings, known workspaces), `.maek/file-access.json` (approved folders),
`.maek/custom-page-grants/` (which HTML pages may save), and logs of crashes and updates. The logs
contain no note content.

## Main flows

### Opening a workspace

1. The app restores the last workspace, opens the folder a new window was launched with, or shows the
   first-workspace setup.
2. The main process scans the folder in the background. Tabs open before the scan ends.
3. The size of the scan decides how the folder is watched. Up to 5,000 files and 500 folders,
   everything is watched. Above that, only the top level, open files, databases and expanded folders
   are.
4. The databases and the link index catch up with changes made while the app was closed.

### A file changes on disk

1. The watcher reports events. `fs/eventDam.ts` collects them into batches and drops contradictions,
   such as the delete and add of an atomic save.
2. The tree is patched in place. If the parent folder is unknown, only that folder is read again.
3. An open file reloads. If it has unsaved edits, the app keeps them and shows a conflict.
4. Database rows and links of that file are indexed again.

### Saving a note

1. A pause of 1.5 seconds, a tab switch or Cmd+S starts the save. The editor turns the document back
   into Markdown and puts the frontmatter in front.
2. The main process compares the file with the version the editor loaded. If something else changed it,
   the save stops with a conflict.
3. The new content goes to a temporary file that replaces the original (`fs/safeWrite.ts`).

### An HTML page saves a file

1. The page sends the new content with the version it had read to its own `_api/` address.
2. On the first save the app asks the user. Pages with a manifest declare their files up front instead.
3. The host checks path, format and version, keeps a backup, and replaces the file atomically.

## Repository

```
├── src/             main, preload, renderer, shared, slides-kit
├── resources/       icon, agent skills, first-run guide
├── tests/           unit tests, window tests, fixtures (tests/README.md)
├── scripts/         slides kit, license notices, release, benchmarks
├── docs/            features, design decisions, guides
├── brand.json       name, links and update feed of this build
└── electron-builder.cjs, electron-builder.release.cjs   packaging, official releases
```
