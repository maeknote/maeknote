# Editor Feature

> Tiptap editor with markdown tabs, rich math support, and read-only preview tabs

---

## System Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│                              Renderer Process                             │
│  ┌─────────────────────────────────────────────────────────────────┐    │
│  │  Editor.tsx (Orchestrator)                                       │    │
│  │  ┌─────────────────────────────────────────────────────────────┐│    │
│  │  │ TabBar + NewNoteMenu                                        ││    │
│  │  │  ┌─────┐ ┌─────┐ ┌─────┐                                   ││    │
│  │  │  │ Tab │ │ Tab │ │ Tab │  (preview / pinned)               ││    │
│  │  │  └─────┘ └─────┘ └─────┘                                   ││    │
│  │  └─────────────────────────────────────────────────────────────┘│    │
│  │  ┌─────────────────────────────────────────────────────────────┐│    │
│  │  │ TitleBar (32px file header: path, name, actions slot)       ││    │
│  │  │   (+ "N properties" / "N backlinks" buttons)                ││    │
│  │  └─────────────────────────────────────────────────────────────┘│    │
│  │  ┌─────────────────────────────────────────────────────────────┐│    │
│  │  │ EditorPane (Tiptap; header = FrontmatterPanel, scrolls)     ││    │
│  │  │  ┌──────────────┐ ┌────────────────────────────────────────┐││    │
│  │  │  │BubbleToolbar │ │ Content Area                           │││    │
│  │  │  │ + LinkInput  │ │  - Headings (H1-H3, collapsible)       │││    │
│  │  │  └──────────────┘ │  - Tables (grip handles + context menu)│││    │
│  │  │  ┌──────────────┐ │  - Code blocks (syntax highlighting)   │││    │
│  │  │  │LinkHoverMenu │ │  - Task lists (checklists)             │││    │
│  │  │  │(+copy link)  │ │  - Inline math (KaTeX preview/edit)    │││    │
│  │  │  │              │ │  - Math blocks (KaTeX preview/edit)    │││    │
│  │  │  │              │ │  - Markdown image placeholders         │││    │
│  │  │  │              │ │  - Slash command menu (/)              │││    │
│  │  │  └──────────────┘ │  - Typography rules (→, ←)             │││    │
│  │  │                   └────────────────────────────────────────┘││    │
│  │  └─────────────────────────────────────────────────────────────┘│    │
│  │  ┌─────────────────────────────────────────────────────────────┐│    │
│  │  │ PreviewPane (read-only)                                    ││    │
│  │  │  - Shared DocumentViewer chrome                            ││    │
│  │  │  - PDF.js paged preview                                    ││    │
│  │  │  - DOCX paged document preview                             ││    │
│  │  │  - CSV/XLSX table preview                                  ││    │
│  │  │  - PPTX flat slide preview                                 ││    │
│  │  │  - Text / code preview                                     ││    │
│  │  │  - HTML preview with workspace-scoped local assets          ││    │
│  │  │  - PNG/JPG/JPEG/GIF/WEBP image preview                     ││    │
│  │  └─────────────────────────────────────────────────────────────┘│    │
│  └─────────────────────────────────────────────────────────────────┘    │
│                                                                          │
│  ┌───────────────────────┐     ┌─────────────────────────────────┐      │
│  │         Hooks         │     │         Stores (Zustand)         │      │
│  │  ┌─────────────────┐  │     │  ┌─────────────┐ ┌───────────┐  │      │
│  │  │ useTabBridge    │  │<--->│  │  tabStore   │ │tableStore │  │      │
│  │  │ useTabPersist   │  │     │  │ - tabs[]    │ │- menuState│  │      │
│  │  │ useAutoSave     │  │     │  │ - activeTab │ │- grips    │  │      │
│  │  │ useExtFileSync  │  │     │  ├─────────────┤ └───────────┘  │      │
│  │  │ useGlobalShort  │  │     │  │autoSaveStore│               │      │
│  │                        │     │  │ - status    │               │      │
│  └───────────────────────┘     │  └─────────────┘               │      │
│                                 └─────────────────────────────────┘      │
│              │ IPC (window.api)                                          │
└──────────────┼───────────────────────────────────────────────────────────┘
               │
┌──────────────▼───────────────────────────────────────────────────────────┐
│                              Main Process                                  │
│  ┌─────────────────┐  ┌─────────────────┐                                │
│  │  IPC Handlers   │  │  fs/promises    │                                │
│  │  - fs:file:read │  │  - readFile     │                                │
│  │  - fs:file:write│  │  - writeFile    │                                │
│  │  - fs:file:move │  │  - rename       │                                │
│  └─────────────────┘  └─────────────────┘                                │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## Media in notes

Open MP4, M4V, MOV, WebM, and MKV files from the explorer to play them in a tab. The video fills the pane edge to edge and scales with it, including above its own size; any space left by a different aspect ratio is black. Use the native controls to play, pause, or seek. Moving away from the tab pauses playback and keeps its position for the window session. Files with unsupported codecs offer **Open in Another App**.

Drop a video into a note, paste a file copied in Finder, or choose **Video** from the slash menu. Maek Note copies the file into `.maek-assets/` beside the note and writes an embed such as `![Demo](./.maek-assets/demo.mp4)`. Images use the same syntax. A video import requires a local file. The main process authorizes the pathname and streams byte ranges via `maek-media://`.

A media embed on its own line opens as a block. An embed that shares a line with text or another embed, or sits inside a link, stays inline. A line of adjacent embeds is displayed as a row. Consecutive standalone embeds may gain a blank line when saved.

An embed path may use any spelling the file system accepts, such as NFC or NFD Hangul or a different letter case. The main process approves the file's real path. If a stream stops working while the player is on screen, the player reopens it up to three times and resumes from the same position. This happens after the file is replaced, or after the window has opened more than 64 streams and main closed the oldest. When the file is missing or cannot be read, the player says so instead of showing a generic error.

Native video controls keep their events from the editor. A drag that starts over a video, such as scrubbing the timeline, is cancelled before ProseMirror sees it, so a later drop cannot move the video. `node --test "tests/unit/note-*.test.mjs"` covers this with real mouse input in both the note editor and the slides kit.

## Link to Note picker

`components/note-picker/NotePicker.tsx` opens from `[[`, the **Link to Note** slash item, the bubble toolbar, and **Change** in the link hover menu. Each caller passes the note it was opened from (`useNotePickerStore.open(position, onSelect, sourcePath)`), and that note is never offered.

- **Targets** (`note-picker/linkTargets.ts`): registered databases, plus every file that opens as a note or a preview tab. This is the test `isOpenableFileName` in `src/shared/previewFormats.ts` makes, the same table main uses for the tab view kind. Folders and files that would open only as an unsupported tab (`.zip`, `.npz`, …) are left out.
- **Order**: with an empty query, recent files come first, then notes, databases and HTML pages, then every other file, each group in tree order. With a query, results are ordered by Fuse score, with recency as the tiebreaker.
- **Link text**: the file name, with `.md` dropped. Other files keep their extension (`readings.html`), so the reader can tell what the link opens. Clicking a link opens the target through the same route as Cmd+P.
- **Cost**: the picker is mounted once in `Editor.tsx`, and its panel exists only while it is open. The target list and its Fuse index are cached per searchable-files array (`getLinkTargets`, `getFileListSearchIndex`), so reopening does no work until the workspace changes. Rows are windowed at a fixed height.

`node --test tests/unit/link-picker.test.mjs` covers which files are offered, the order, and search.

## Data Flow Diagrams

### 1. File Open Flow (Explorer -> Editor)

```
┌──────────┐     ┌──────────────────┐     ┌─────────────────┐     ┌──────────────┐
│   User   │     │     Explorer     │     │  workspaceStore │     │  useTabBridge│
└────┬─────┘     └────────┬─────────┘     └────────┬────────┘     └──────┬───────┘
     │                    │                        │                     │
     │  Click file        │                        │                     │
     │ ──────────────────>│                        │                     │
     │                    │                        │                     │
     │                    │ setFileOpenIntent()    │                     │
     │                    │ ──────────────────────>│                     │
     │                    │                        │                     │
     │                    │                        │  subscribe()        │
     │                    │                        │ ───────────────────>│
     │                    │                        │                     │
     │                    │                        │                     │ IPC: getFileViewKind
     │                    │                        │                     │──────────────>
     │                    │                        │                     │
     │                    │                        │                     │ <── editor / preview / unsupported
     │                    │                        │                     │
     │                    │                        │                     │ tabStore.openTab()
     │                    │                        │                     │──────────>
     │                    │                        │                     │
     │<──────────────────── UI Update: Display content in editor ────────────────────────
```

### 2. Tab Lifecycle Flow (Ephemeral / Pinned)

```
┌──────────────────────────────────────────────────────────────────────────┐
│                           Tab States                                      │
│                                                                          │
│   ┌─────────────┐  Double-click ┌─────────────┐                          │
│   │  EPHEMERAL  │ ─────────────>│   PINNED    │                          │
│   │  (temporary)│  or edit      │ (permanent) │                          │
│   │             │               │             │                          │
│   │ • Replaced  │               │ • Remains   │                          │
│   │   by next   │               │   in tab bar│                          │
│   │   preview   │               │ • Tracks    │                          │
│   └─────────────┘               │   dirty     │                          │
│                                 │   state     │                          │
│                                 └─────────────┘                          │
│   Single click: Opens as ephemeral tab                                    │
│                                                                          │
│   Double click or edit: Pins the tab                                     │
└──────────────────────────────────────────────────────────────────────────┘
```

### 3. Save Pipeline (`services/tabSaveService.ts`)

Every save path — Cmd+S, autosave, tab switch, window blur, close, title
rename, explorer rename/move, workspace switch and the database note popup —
goes through `saveTabSession(sessionId)`.

```
saveTabSession(sessionId)
  │ wait for an in-flight save / rename of this session
  │ flushEditBuffers(sessionId)      ← property key/number/list drafts
  │ clean → 'clean'   conflict state → 'conflict' (autosave paused)
  │ normalization-only diff → markSaved, no write
  │ snapshot { body, frontmatter raw, composed file }
  │ window.api.writeFile(path, content, { base: tab.diskBaseline })
  │      main: hash check → temp file → re-check → rename (src/main/fs/safeWrite.ts)
  ├─ success  → applySaveResult(snapshot, new baseline); still dirty? save again
  ├─ CONFLICT_CHANGED / CONFLICT_DELETED → saveState 'conflict' + SaveProblemBanner
  └─ PERMISSION / NO_SPACE / … → saveState 'error' + banner (Retry)
```

- **Session id**: `TabItem.sessionId` is created per opened tab and survives
  rename/move (`id` is the path and changes). Saves and edit buffers are keyed
  by it, so a rename during a save updates the right tab.
- **Serialization**: one write per session at a time; input typed during a
  write stays dirty and is written by the follow-up save. Only the written
  snapshot becomes `savedBodyContent` / `savedRaw`.
- **Baseline**: `FILE_READ` returns `baseline { hash, mtimeMs, size }`; each
  successful write returns the next one. Conflicts compare content hashes —
  an mtime-only change (sync tools, `touch`) is not a conflict.
- **Atomic write**: temp file `.<name>.<id>.maek-tmp` in the same folder,
  `datasync`, rename. Symlinks are written through, the file mode is kept, and
  a writable file in a read-only folder falls back to an in-place write. Temp
  names are hidden from the tree and the watcher. Known limit: an external
  write landing between the final re-check and the rename is overwritten
  (milliseconds).
- **Writers without a baseline** (workspace settings, templates) keep
  unconditional (atomic) writes. New notes use
  `createOnly` and never replace an existing file.
- **Close / rename / workspace switch** run only after a successful save
  (`closeTabsAfterSave`, `runAfterSave`, `runPathChangeAfterSave`,
  `saveTabsBeforeWorkspaceSwitch`). A failed save keeps the tab open with its
  draft and shows why.

### 3a. Save Problems (`components/SaveProblemBanner.tsx`)

Shown under the breadcrumb (and in the database popup) while
`tab.saveState.status` is `conflict` or `error`. The tab bar shows a warning
icon on the tab.

| Action               | Effect                                                                                          |
| -------------------- | ----------------------------------------------------------------------------------------------- |
| Reload               | Confirm if dirty, then load the disk version (hidden when the file was deleted)                 |
| Save a copy          | Flush input, write `<name> copy.md` (create-only) and open it; the original tab keeps its draft |
| Overwrite / Recreate | Confirm, then write the tab's version with `force`                                              |
| Retry                | Error state only: run the save again                                                            |
| Close                | Confirm if dirty, close without saving; the draft stays in Cmd+Shift+T history                  |

### 3b. Auto-Save Triggers (`hooks/useAutoSave.ts`)

1. Content change → 1.5s debounce → save the active tab (skipped while in conflict)
2. Tab switch → save the previous tab
3. Window blur → save the active tab
4. beforeunload → `saveAllTabs()` (best effort)

The tab bar indicator (`useAutoSaveStore`: idle / saving / saved) is updated
by user-visible saves.

### 3c. External File Sync Flow (useExternalFileSync)

- One worker-wide watcher per root/depth fans events out to subscribed windows;
  hidden-file filtering is applied per window, including after scope changes.
- Main suppresses an event for the writer for up to 2s only when the current disk
  hash still matches the written bytes. Other windows receive the event.
- `services/externalFileSync.ts` handles both watcher events and recovery checks.
  Same bytes update the baseline metadata without reloading.
- Window focus, visibility restoration and split-pane tab activation trigger a
  debounced `fs:stat:batch` for visible tabs. Unchanged mtime/size cause no content
  read. Preview reads record their disk metadata, including the bounded XLSX worker.
- **Clean tab** → silent reload with scroll and a clamped selection preserved.
- **Dirty tab or pending input** → `saveState: conflict (changed)`; the draft and
  old baseline are kept and autosave pauses until the user chooses a banner action.
- A recovered change absent from watcher notifications records
  `[external-sync] missed-by-watcher`, with watch mode and workspace window count.
- The tab context menu offers **Reload from Disk**. Open the command picker with
  Cmd/Ctrl+Shift+P, or type `>` in file search, to run the same action. Dirty drafts
  require the same discard confirmation as the save problem banner.
- Preview reloads retain zoom; PDFs restore the visible page and its relative
  scroll position even when page dimensions change.

### 3d. Edit Buffers (`services/editBuffers.ts`, `hooks/useEditBuffer.ts`)

Input that lives in component state before reaching the store registers a
buffer `{ hasPending, flush, discard }` under the tab's session id. Saving,
closing, renaming, copying the markdown and saving a copy flush them first.

| Input        | Pending when                                     | Escape                                          |
| ------------ | ------------------------------------------------ | ----------------------------------------------- |
| Property key | trimmed draft differs and is a valid, unused key | reverts, blur does not commit, popup stays open |
| Number value | draft parses to a different number               | reverts, blur does not commit                   |
| List item    | non-empty text not yet entered                   | —                                               |
| Note title   | —                                                | reverts, blur does not rename                   |

### 3e. Frontmatter Contract (`src/shared/frontmatter.ts`)

- `splitMarkdownFile` records `bodySeparator` (exact text between the closing
  fence and the body); `composeMarkdownFile(..., bodySeparator)` restores it, so
  an unedited note re-composes byte-identically for LF/CRLF, 0/1/many blank
  lines and frontmatter-only files. A frontmatter-only file that gains a body
  gets the canonical blank line.
- A UTF-8 byte order mark before the opening fence is reported as `bom` and
  put back by compose; a BOM file without frontmatter is all body.
- The properties panel (`utils/yamlProperties.ts`) edits the parsed YAML
  document in place: untouched values, nested maps, mixed-type lists,
  comments, quoting and key order stay as they were; renames keep the pair;
  CRLF YAML stays CRLF. Byte identity of the whole YAML is not promised.
- The database row writer uses the same split/compose and
  `patchYamlFields`, writes atomically against the baseline it just read, and
  refuses to rewrite YAML it cannot parse.

### 4. Dirty Detection Flow

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│    Tiptap    │     │  EditorPane  │     │   tabStore   │     │    TabBar    │
└──────┬───────┘     └──────┬───────┘     └──────┬───────┘     └──────┬───────┘
       │                    │                    │                    │
       │  onUpdate event    │                    │                    │
       │───────────────────>│                    │                    │
       │                    │                    │                    │
       │                    │ getMarkdown()      │                    │
       │                    │────────────────────│                    │
       │                    │                    │                    │
       │                    │ updateBodyContent()│                    │
       │                    │───────────────────>│                    │
       │                    │                    │                    │
       │                    │                    │ isTabDirty()       │
       │                    │                    │ (body/raw YAML)?   │
       │                    │                    │───────────────────>│
       │                    │                    │    Show dirty      │
       │                    │                    │    indicator (dot) │
```

### 5. Tab Session Persistence Flow

```
┌──────────────────────────────────────────────────────────────────────────┐
│                       Tab Persistence (useTabPersistence)                  │
│                                                                          │
│   SAVE (debounced 1s + beforeunload flush):                              │
│   tabStore change → 1s debounce → getSessionSnapshot() → saveTabSession  │
│                                   → .maek/tabs.json                      │
│                                                                          │
│   RESTORE (on workspace load):                                           │
│   loadHeadingCollapseState(root) → loadTabSession() →                    │
│   resolveTabOpenPayload() for each persisted tab → openTab() in order    │
│   → setActiveTab(). Legacy per-tab collapsedHeadings are migrated once.  │
│                                                                          │
│   WORKSPACE SWITCH:                                                      │
│   saveTabsBeforeWorkspaceSwitch() (abort on failure) → save session →    │
│   closeAllTabs() → restore new                                           │
│                                                                          │
│   RECENTLY CLOSED HISTORY:                                               │
│   closeTab() snapshots tab + scrollTop in-memory (max 20)               │
│   → ⌘⇧T reopens it; unsaved edits come back still unsaved               │
└──────────────────────────────────────────────────────────────────────────┘
```

### 6. Collapsed Headings (`stores/headingCollapseStore.ts`)

Folds belong to the note, not the tab: they survive closing the tab and
reopening the file, follow rename/move (`movePath`), are dropped on delete
(`forgetPath`), and are stored in `.maek/editor-state.json` keyed by the
workspace-relative path. Changes are sent as patches (300ms debounce, flushed
on unload) that main merges under a per-file queue and forwards to other
windows on the same workspace (`onEditorStateChanged`). An editor applies
persisted folds once after mount (or when they arrive later) and never
overrides folds the user already changed in that editor.

A fold hides its section as it was when folded (`HeadingFold.hiddenTo`).
Enter at the end of a folded heading opens a line below the hidden part, and
lines added there stay visible until the heading is folded again; Backspace at
the start of that line never joins into hidden text. Such a fold is persisted as
`<heading key>+<hidden block count>` so it survives remounts.

---

## State Management

### tabStore (Zustand)

```
┌─────────────────────────────────────────────────────────────────────────┐
│                              tabStore                                    │
├─────────────────────────────────────────────────────────────────────────┤
│  State                          │  Actions                              │
│  ─────                          │  ───────                              │
│  tabs: TabItem[]                │  openTab(id, name, parentName,       │
│  activeTabId: string | null     │         payload, isEphemeral)        │
│  scrollPositionsByTabId:        │  closeTab(id, options?)              │
│    Record<string, number>       │  closeTabs(ids, options?)            │
│  recentlyClosedTabs:            │  setActiveTab(id)                    │
│    ClosedTabSnapshot[]          │  pinTab(id)                          │
│                                 │  updateBodyContent(id, content)      │
│                                 │  updateFrontmatterRaw(id, raw)       │
│                                 │  toggleFrontmatterExpanded(id)       │
│                                 │  markSaved(id) / applySaveResult()   │
│                                 │  rebaseSaved(id, normalizedBody)     │
│                                 │  setDiskFileContent(id, raw)         │
│                                 │  reloadContent(id, payload)          │
│                                 │  renameTab(oldId, newId, newName)    │
│                                 │  rebasePaths(oldPrefix, newPrefix)   │
│                                 │  updateScrollPosition(id, scrollTop) │
│                                 │  invalidatePreview(id)               │
│                                 │  reorderTabs(from, to)               │
│                                 │  closeAllTabs(options?)              │
│                                 │  reopenLastClosedTab()               │
│                                 │  getTabsUnderPath(pathPrefix)        │
│                                 │  getSessionSnapshot()                │
├─────────────────────────────────┴───────────────────────────────────────┤
│  TabItem = {                                                             │
│    id: string,             // Absolute file path (unique ID)            │
│    name: string,           // Filename with extension                   │
│    parentName: string,     // Parent folder name (for disambiguation)   │
│    bodyContent: string,    // Current markdown body (Tiptap output)     │
│    savedBodyContent: string, // Body at last save                       │
│    diskFileContent: string,  // Raw frontmatter+body as last read/written│
│    diskNormalizedBody: string, // Tiptap-normalized snapshot of disk    │
│                                // body, captured in EditorPane onCreate;│
│                                // baseline for semantic-change guard.    │
│    frontmatter: {          // YAML frontmatter state                    │
│      raw, savedRaw, expanded, validationError, lineEnding               │
│    },                                                                   │
│    viewKind: 'editor' | 'preview' | 'unsupported' | 'database',         │
│    previewFormat: 'pdf' | 'docx' | 'csv' | 'xlsx' | 'pptx' | 'image' | 'text' | 'code' | null, │
│    previewNonce: number,   // Incremented to force preview reload       │
│    isEphemeral: boolean,   // Temporary tab replaced by next ephemeral  │
│    isPopup?: boolean,      // True for tabs injected by NotePopupModal; │
│                            // excluded from session persistence.         │
│  }                                                                       │
├─────────────────────────────────────────────────────────────────────────┤
│  Selector Hooks (Optimized re-rendering)                                 │
│  ──────────────────────────────────────                                  │
│  useTabs(), useActiveTabId(), useActiveTab(), useTabScrollTop(),        │
│  useDuplicateNames()                                                     │
└─────────────────────────────────────────────────────────────────────────┘
```

`recentlyClosedTabs` is renderer-only history. It restores editor/preview tabs and their last
known scroll positions, but it is not persisted to `.maek/tabs.json`.

### tableStore (Zustand)

```
┌─────────────────────────────────────────────────────────────────────────┐
│                             tableStore                                   │
├─────────────────────────────────────────────────────────────────────────┤
│  State                          │  Actions                              │
│  ─────                          │  ───────                              │
│  menuOpen: boolean              │  openMenu(type, index, pos, tablePos) │
│  menuType: 'row' | 'column'     │  closeMenu()                          │
│  menuPosition: { x, y }         │  showGrips(tablePos, row, col)        │
│  menuTargetIndex: number        │  hideGrips()                          │
│  activeTablePos: number | null  │  setHoveredRow(index)                 │
│  gripsVisible: boolean          │  setHoveredColumn(index)              │
│  gripsTablePos: number | null   │  reset()                              │
│  hoveredRowIndex: number | null │                                       │
│  hoveredColumnIndex: number     │                                       │
├─────────────────────────────────┴───────────────────────────────────────┤
│  Note: Manages table UI state (grip handles, context menu, hover).      │
│  Grips appear on double-click; context menu appears on grip click.      │
└─────────────────────────────────────────────────────────────────────────┘
```

### Data Transformation

````
JSON Document (Tiptap)                    Markdown File (.md)
┌─────────────────────────┐              ┌─────────────────────────────┐
│ { type: 'doc',          │              │ # Heading 1                 │
│   content: [            │              │                             │
│     { type: 'heading',  │   serialize  │ This is **bold** text.      │
│       attrs: {level: 1},│ ───────────> │                             │
│       content: [...] }, │              │ | Col 1 | Col 2 |           │
│     { type: 'paragraph',│              │ |-------|-------|           │
│       content: [...] }, │              │ | Data  | Data  |           │
│     { type: 'table',    │              │                             │
│       content: [...] }  │   parse      │ ```python                   │
│   ]                     │ <─────────── │ print("hello")              │
│ }                       │              │ ```                         │
└─────────────────────────┘              └─────────────────────────────┘
         ▲                                           │
         │                                           │
    EditorPane                                  File System
    (memory)                                    (disk)
````

---

## Tab Bar Appearance

The tab bar keeps its behavior (drag reordering, tab groups, save status) and
matches the sidebar visually:

- The bar is `h-10 bg-warm-vellum` (40px) with a 1.5px `border-subtle` line at the
  bottom (an inset shadow, so tabs can paint over it).
- Tabs are straight: full bar height, `pl-2.5 pr-1 text-xs`, max 200px, a
  16px close slot, and a
  1.5px `border-subtle` divider on the right, inset 12px from the top and bottom (16px tall)
  (an `::after` line), hidden on the active tab and the tab rendered just before
  it (`hideDivider`). Active: `bg-surface text-neutral-ink`
  with the close button always shown; a flat white fill matching the document
  background, with no border or rounded corners.
  Inactive: `text-muted-text`, `hover:bg-surface-overlay`. No accent color for
  ungrouped tabs. Ephemeral tabs are italic.
- Names use `FileNameLabel` (muted extension; `Database` label).
  There are no file type icons.
  Duplicate names still show the parent folder in small muted text.
- A dirty tab shows a red dot that turns into the close button on hover.
- Drag reordering shows a 2px `maek-red` drop indicator between items.
  Leaving the tab bar clears the hint. Drop, Escape, and window blur clear the
  tab bar's drag state through the shared pane drag session, including when a
  pane drop removes the source tab before it can deliver `dragend`.
- Expanded tab groups have a 1px underline in the group color under the group
  header and their tabs. The active tab in a group drops the underline and shows
  a 2px bar in the group color along its top edge instead (no side borders).
  The group header has no right divider.
  The group name uses the group color.
- The `+` (new note) button sits right after the last tab, inside the scrolling
  tab area. The pane actions button lives in each pane's file header, next to
  the copy button (`SplitLayoutControl`).
- `+`, the pane actions button, and the panel toggles use `icon-button` /
  `sidebar-toggle-button`.
- In the single-pane layout the active pane has no outline, so the document
  meets the tab bar without a line. Split layouts keep the outline.

---

## Component Hierarchy

````
Editor.tsx (Orchestrator)
├── TabBar.tsx                     # Tab strip with drag-drop reordering
│   ├── Tab.tsx                    # Individual straight tab (preview, pinned, dirty state)
│   └── NewNoteMenu.tsx            # File create/open dropdown
├── TitleBar.tsx                   # Shared 32px file header for every viewer
├── Breadcrumb.tsx                 # Parent folders shown inside the header
├── file-header/                   # useFileRename + FileHeaderActions slot
├── FrontmatterPanel.tsx           # Properties / YAML body (toggle lives in header)
├── FilePicker.tsx                 # Open existing file modal
└── EditorPane.tsx                 # Tiptap editor wrapper (throttled scroll tracking)
    ├── BubbleToolbar.tsx          # Floating toolbar on text selection
    │   ├── Bold / Italic / Strikethrough / Code buttons
    │   ├── Link button -> LinkInput.tsx (URL input)
    │   └── Heading selector (H1-H3)
    ├── LinkHoverMenu.tsx          # Link hover popup (URL + copy/edit/unlink)
    ├── CodeBlockView.tsx          # Custom code block (language selector + copy button)
    ├── MermaidPreview.tsx         # Debounced Mermaid diagram preview for ```mermaid blocks (lazy-loaded renderer, SVG cache in utils/mermaidRender.ts)
    ├── MathInlineView.tsx         # Inline math node view
    ├── MathBlockView.tsx          # KaTeX-backed block math node view
    ├── TableOverlay.tsx           # Table controls container
    │   ├── RowGrip.tsx            # Row handle (left)
    │   ├── ColumnGrip.tsx         # Column handle (top)
    │   ├── TableAddButtons.tsx    # Add row/column at edges
    │   └── TableContextMenu.tsx   # Right-click menu (add/delete row/column)
    └── SlashMenu.tsx              # Command palette (SlashCommand extension)
        └── SlashMenuItem.tsx      # Individual command (icon, title, description)
````

---

## File Reference

| File                                            | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Editor.tsx`                                    | Main orchestrator, tab bridge, save/rename handlers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `components/TabBar.tsx`                         | Tab strip, drag-drop reordering, sidebar toggle, context-aware new note                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `components/Tab.tsx`                            | Individual tab (ephemeral state, dirty indicator)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `components/TitleBar.tsx`                       | Shared 32px file header aligned with the sidebar workspace button: folder path, inline rename (fixed extension or Database label), format action slot, Markdown copy and properties toggle, Source/Properties switch                                                                                                                                                                                                                                                                                                                                                                            |
| `components/Breadcrumb.tsx`                     | Parent folder buttons inside the header; click reveals the folder in the tree                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `components/file-header/useFileRename.ts`       | Enter commits, Escape reverts without committing, blur commits, failure rolls back                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `components/file-header/FileHeaderSlot.tsx`     | `FileHeaderActions` portals format actions (PDF page/zoom, text wrap/copy) into the header; renders inline when there is no header                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `components/FrontmatterPanel.tsx`               | Properties or raw YAML body shown when expanded from the header; invalid YAML always shows raw source                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `components/preview/VideoPreviewPane.tsx`       | Local video tab with native controls and session playback position                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `extensions/image/imageSchema.ts`               | Shared block and inline media schema for notes and slides                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `components/HeadingRail.tsx`                    | 2rem marker rail, vertically centered in the pane, that expands to a 12.5rem translucent glass (modal surface) H1–H3 outline on hover or keyboard focus (up to the full pane height); `aria-current` marks the active heading; reduced-motion disables transitions                                                                                                                                                                                                                                                                                                                              |
| `components/NewNoteMenu.tsx`                    | File create/open dropdown menu                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `components/FilePicker.tsx`                     | Open existing file modal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `components/EditorPane.tsx`                     | Tiptap initialization, markdown editing, keyboard shortcuts, throttled scroll tracking                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `components/image/ImageView.tsx`                | Image node view with blob-URL rendering, session-scoped resize handles, and inline delete button                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `components/math-inline/MathInlineView.tsx`     | Inline math node view with edit/preview toggle                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `components/preview/DocumentViewer.tsx`         | Shared read-only preview shell that fills the pane edge to edge (no inset card), with flat page controls and zoom controls in the file header                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `components/preview/PreviewPane.tsx`            | Preview router for supported non-markdown formats; loads heavy renderers on demand and reports resource use                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `components/preview/previewRenderers.ts`        | On-demand loading of the PDF, DOCX and PPTX renderer chunks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `components/preview/retainedPreviewBudget.ts`   | Eviction plan for retained preview views (view count, source and render byte budgets)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `components/preview/previewResources.ts`        | `useReportRenderBytes` for per-format render memory estimates                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `components/preview/pdfRenderQueue.ts`          | Two-slot render queue with abort for PDF pages                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `components/preview/pdfRenderGeneration.ts`     | Monotonic render-generation guard so a stale (cancelled/lower-scale) PDF render can never paint over a newer one (tested by `tests/unit/pdf-render-generation.test.mjs`)                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `components/preview/pdfSearchModel.ts`          | Pure full-document PDF search: page text built from text-content items, normalization (diacritics/whitespace/case) with an offset map back to the original text, per-item highlight segments, wrap-around cycling, status label (tested by `tests/unit/pdf-search-model.test.mjs`)                                                                                                                                                                                                                                                                                                              |
| `components/preview/usePdfSearch.ts`            | Hook: extracts per-page text once per document (same text-content options as the text layer, so item indexes match its spans) and tracks matches, active index and per-page highlight segments                                                                                                                                                                                                                                                                                                                                                                                                  |
| `components/preview/pdfTextLayerSelection.ts`   | Port of the PDF.js viewer's text selection handling (`endOfContent` + `selecting` state, normalized copy) for the custom text layers                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `components/preview/ImagePreviewPane.tsx`       | Read-only image preview (object URL, revoked on unmount)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `components/preview/PdfPreviewPane.tsx`         | PDF.js-backed paged preview with virtualized pages, text layer, page navigation, and zoom. The page canvas persists across scale changes (no per-scale remount) and renders into an off-screen canvas swapped in atomically under a render-generation guard, so zooming never blanks the page. Adds a Cmd/Ctrl+F full-document find bar (opens whenever the PDF is the focused pane's tab) that highlights only the matched characters and scrolls to the current match, fit-width/fit-page, 90° rotation, internal/external link overlays, and a collapsible outline (table-of-contents) panel |
| `components/preview/DocxPreviewPane.tsx`        | Mammoth + DOMPurify document preview rendered inside the shared preview shell with zoom controls                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `components/preview/SheetPreviewPane.tsx`       | CSV spreadsheet editor entry                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `components/preview/XlsxPreviewPane.tsx`        | XLSX read-only grid: coordinate-preserving model, row numbers + column letters, bottom sheet tabs (footer slot), range selection (click/drag/Shift/arrows + edge auto-scroll) and Cmd/Ctrl+C TSV copy                                                                                                                                                                                                                                                                                                                                                                                           |
| `components/preview/xlsxModel.ts`               | Pure XLSX viewport/coordinate model and bounded-grid TSV range serialization (tested by `tests/unit/xlsx-model.test.mjs`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `components/preview/PptxFlatPreviewPane.tsx`    | Flat PPTX slide preview UI: draws parsed shapes (SVG preset geometry with fill/outline/arrowheads plus rich paragraphs), pictures and tables, with zoom and slide navigation                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `components/preview/pptxParser.ts`              | PPTX → flat slide model. Walks each slide's shape tree in drawing order (groups mapped through `chOff`/`chExt`, `grpFill` inherited, `mc:AlternateContent` via its fallback), resolves positions by placeholder inheritance, theme colors through the master `clrMap`, and paragraph styles/bullets through shape `lstStyle` → layout → master placeholder → master `txStyles`. Not modelled: custom geometry, image cropping (`srcRect`), master/layout decoration shapes, charts, SmartArt                                                                                                    |
| `components/preview/pptxColor.ts`               | Pure DrawingML color modifiers (`lumMod`/`lumOff`/`tint`/`shade`/`satMod`/`alpha`) (tested by `tests/unit/pptx-model.test.mjs`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `components/preview/pptxGeometry.ts`            | Pure preset-geometry paths (rect, roundRect, ellipse, triangles, diamond, arrows, connectors; unknown presets fall back to the bounding box), auto-number labels and symbol-font bullet mapping (tested by `tests/unit/pptx-model.test.mjs`)                                                                                                                                                                                                                                                                                                                                                    |
| `components/preview/pptxModel.ts`               | Pure PPTX placeholder-inheritance model: `placeholderMatches` (idx then type, with ctrTitle/subTitle folding) and `resolveTransform` walking the layout/master chain (tested by `tests/unit/pptx-model.test.mjs`)                                                                                                                                                                                                                                                                                                                                                                               |
| `components/preview/TextPreviewPane.tsx`        | Read-only text and code preview with syntax highlighting, wrapping toggle, and copy action                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `components/preview/HtmlPreviewPane.tsx`        | Sandboxed iframe preview for HTML pages on per-page `maek-preview://` origins, with the save permission banner and lock button                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `components/preview/useAnchoredPreviewZoom.ts`  | Cmd/Ctrl+wheel and trackpad pinch zoom anchored on both axes; shared by PDF, DOCX, PPTX, XLSX, image, and CSV surfaces                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `components/bubble-toolbar/BubbleToolbar.tsx`   | Floating toolbar on selection (marks, link, link to note)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `components/bubble-toolbar/LinkInput.tsx`       | URL input for link insertion                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `components/code-block/CodeBlockView.tsx`       | Custom code block with language selector dropdown and copy button                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `components/code-block/index.ts`                | Barrel export for CodeBlockView                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `components/math-inline/index.ts`               | Barrel export for MathInlineView                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `components/math-block/MathBlockView.tsx`       | Block math node view with editable LaTeX source and KaTeX preview                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `components/link-hover-menu/LinkHoverMenu.tsx`  | Link hover popup (copy/edit/unlink)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `components/slash-menu/SlashMenu.tsx`           | Command palette menu                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `components/slash-menu/SlashMenuItem.tsx`       | Individual command item                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `components/table/TableOverlay.tsx`             | Table controls container                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `components/table/RowGrip.tsx`                  | Row resize/action handle                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `components/table/ColumnGrip.tsx`               | Column resize/action handle                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `components/table/TableAddButtons.tsx`          | Add row/column buttons                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `components/table/TableContextMenu.tsx`         | Table context menu                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `hooks/useTabBridge.ts`                         | Explorer fileOpenIntent -> tab system bridge (saves tabs on workspace switch)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `hooks/useTabPersistence.ts`                    | Tab session save (debounced + beforeunload) and restore from `.maek/tabs.json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `hooks/useAutoSave.ts`                          | Auto-save hook (debounce, tab switch, blur, beforeunload) + `useAutoSaveStore`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `hooks/useExternalFileSync.ts`                  | Detects external file modifications and reloads/notifies open tabs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `hooks/useHeadingCollapseSync.ts`               | Restores collapsed heading state on editor mount and syncs plugin state changes back to the heading collapse store                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `hooks/useGlobalShortcuts.ts`                   | Global keyboard shortcuts (⌘N, ⌘P/⌘O, ⌘W, ⌘⇧T, ⌘[, ⌘1-9)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `stores/tabStore.ts`                            | Zustand - tab state, preview/pinned lifecycle, scroll position map, recently closed history, path rebasing, session snapshot, three-tier disk/saved/current content tracking (`diskFileContent` / `diskNormalizedBody` / `savedBodyContent`) with `rebaseSaved` and `setDiskFileContent` actions                                                                                                                                                                                                                                                                                                |
| `stores/headingCollapseStore.ts`                | Zustand - per-tab collapsed heading keys, synced to tab session persistence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `stores/imageResizeStore.ts`                    | Zustand - session-scoped image resize widths keyed by `notePath::src`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `services/noteImageImport.ts`                   | Renderer-side image and video import and placeholder anchors                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `utils/editorSelection.ts`                      | Extract selected text with line numbers from Tiptap editor                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `utils/frontmatter.ts`                          | Split/compose markdown frontmatter, validation, dirty detection helpers, `hasSemanticChangeFromDisk` (silent-dirty guard)                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `utils/mathPreview.ts`                          | Shared KaTeX preview renderer for inline and block math                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `utils/openFileTab.ts`                          | Resolves editor/preview/unsupported tab payloads                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `stores/tableStore.ts`                          | Zustand - table UI state (grips, menu, hover)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `extensions/index.ts`                           | Extension registry (getEditorExtensions)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `extensions/code-block/index.ts`                | MaekCodeBlock extension (CodeBlockLowlight + ReactNodeViewRenderer)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `extensions/heading/index.ts`                   | `MaekHeading` extension with collapsible top-level section decorations and restore meta support                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `extensions/heading/headingKeys.ts`             | Content-based heading key generation for position-independent collapse persistence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `extensions/image/index.ts`                     | Block and inline media extensions, insertion placeholders, and media-row decorations                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `extensions/math-inline/index.ts`               | Inline math markdown parse/serialize + node view registration                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `extensions/math-block/index.ts`                | Math block markdown parse/serialize + node view registration                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `extensions/taskListInputRule.ts`               | Custom input rule for task lists                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `extensions/typographyRules.ts`                 | Typography auto-replacements (`->` → `→`, `<-` → `←`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `extensions/search-highlight.ts`                | Find-in-note: per-textblock matches (case/diacritic/whitespace folding via `pdfSearchModel`) drawn as decorations only, so the document, saved Markdown and undo history are untouched (tested by `tests/unit/note-search.test.mjs`)                                                                                                                                                                                                                                                                                                                                                            |
| `components/find-bar/FindBar.tsx`               | Floating find bar shared by the note editor and PDF preview (Enter / Shift+Enter to step, Escape to close; IME-safe)                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `extensions/slash-command/slashCommand.ts`      | Slash command Tiptap extension                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `extensions/slash-command/slashCommandItems.ts` | Command definitions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `extensions/table/MaekTable.ts`                 | Custom table extension                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `extensions/table/tableCommands.ts`             | Table action commands                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `utils/displayName.ts`                          | Filename formatting utility                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `utils/fileIcons.ts`                            | File type icon mapping                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `styles/editor.css`                             | Editor CSS (tables, code blocks, menus, links)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `types.ts`                                      | TypeScript interfaces (TabItem, TableInfo, etc.)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

---

## IPC Channels

| Channel                       | Direction   | Purpose                                                                          |
| ----------------------------- | ----------- | -------------------------------------------------------------------------------- |
| `fs:file:read`                | R->M        | Read text/markdown content for editing                                           |
| `fs:file:getViewKind`         | R->M        | Resolve whether a path opens as `editor`, `preview`, or `unsupported`            |
| `fs:file:readPreviewSource`   | R->M        | Read preview bytes plus resolved renderer metadata for supported preview formats |
| `fs:file:write`               | R->M        | Write file content                                                               |
| `fs:file:move`                | R->M        | Rename file (move to new name in same directory)                                 |
| `fs:file:contentChanged`      | M->R        | External file content modification notification                                  |
| `window:setPinchZoomEnabled`  | R->M        | Temporarily allow native pinch gestures for preview zoom surfaces                |
| `editor:openImageDialog`      | R->M        | Open an image or video picker near the current note                              |
| `media:openStream`            | R->M        | Authorize a local video and issue a temporary stream URL                         |
| `media:closeStream`           | R->M        | Revoke the stream URL and cancel reads                                           |
| `editor:readClipboardSources` | R->M (sync) | Read clipboard images and local media references                                 |
| `editor:importNoteImages`     | R->M        | Copy images and videos into `.maek-assets/` and return relative paths            |
| `tabs:session:save`           | R->M        | Save tab session to `.maek/tabs.json`                                            |
| `tabs:session:load`           | R->M        | Load tab session from `.maek/tabs.json`                                          |

> R->M: Renderer to Main

---

## Tiptap Extensions

| Extension                  | Package                                               | Configuration                                                                                                                                                               |
| -------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| StarterKit                 | `@tiptap/starter-kit`                                 | `heading: false`, `codeBlock: false`, `dropcursor: { color: 'var(--color-accent)', width: 2 }`                                                                              |
| MaekHeading                | Custom (`heading/index.ts`)                           | Restricts headings to H1-H3 and adds collapsible section toggles via ProseMirror decorations                                                                                |
| Placeholder                | `@tiptap/extension-placeholder`                       | `"Type '/' for commands..."`                                                                                                                                                |
| Markdown                   | `tiptap-markdown`                                     | `html: true`, `transformPastedText: true` (preserves non-serializable pasted table HTML instead of degrading to `[table]`)                                                  |
| MarkdownComments           | Custom (`markdownComment.ts`, part of `MaekMarkdown`) | Keeps `<!-- … -->` verbatim as read-only block and inline atoms (Marp directives, speaker notes); before, comments were dropped on the first save                           |
| TaskList                   | `@tiptap/extension-task-list`                         | -                                                                                                                                                                           |
| TaskItem                   | `@tiptap/extension-task-item`                         | `nested: true`                                                                                                                                                              |
| TaskListShortcut           | Custom (`taskListInputRule.ts`)                       | Input rule for task list creation                                                                                                                                           |
| MaekTable                  | Custom (`table/MaekTable.ts`)                         | No manual column resize                                                                                                                                                     |
| TableRow                   | `@tiptap/extension-table-row`                         | -                                                                                                                                                                           |
| TableHeader                | `@tiptap/extension-table-header`                      | -                                                                                                                                                                           |
| TableCell                  | `@tiptap/extension-table-cell`                        | -                                                                                                                                                                           |
| MaekCodeBlock              | Custom (`code-block/index.ts`)                        | Extends `CodeBlockLowlight` with `ReactNodeViewRenderer(CodeBlockView)` — language selector dropdown, copy button, `lowlight` for common languages, default: `plaintext`    |
| MathInline                 | Custom (`math-inline/index.ts`)                       | Parses `$...$` inline math, inserts editable inline KaTeX atoms, serializes back to Markdown                                                                                |
| MathBlock                  | Custom (`math-block/index.ts`)                        | Parses `$$...$$` blocks, supports the `$$ ` input rule and `Mod-Alt-M`, renders editable KaTeX preview blocks                                                               |
| MaekImage, MaekInlineImage | Shared schema in `image/imageSchema.ts`               | Markdown image and video nodes for standalone blocks and inline embeds. Block embeds retain a blank line before the next block.                                             |
| Link                       | `@tiptap/extension-link`                              | `openOnClick: false`, `autolink: true`, `linkOnPaste: true`                                                                                                                 |
| TypographyRules            | Custom (`typographyRules.ts`)                         | Input rules: `->` → `→`, `<-` → `←`                                                                                                                                         |
| SearchHighlight            | Custom (`search-highlight.ts`)                        | Cmd/Ctrl+F find in note: opens when the note is the focused pane's tab, seeds the query from a short selection, starts at the cursor, closes by selecting the current match |
| MissingNoteLinks           | Custom (`missing-note-links.ts`)                      | Dims note links whose target is gone (decorations only; checked by `useMissingNoteLinks`). See [backlinks.md](./backlinks.md#missing-links)                                 |
| SlashCommand               | Custom (`slash-command/slashCommand.ts`)              | Triggered by `/`, renders command palette                                                                                                                                   |

### Slash Command Items

| Command      | Description                      | Shortcut | Search Terms                          |
| ------------ | -------------------------------- | -------- | ------------------------------------- |
| Heading 1    | Large heading                    | #        | h1, heading, title                    |
| Heading 2    | Medium heading                   | ##       | h2, heading, subtitle                 |
| Heading 3    | Small heading                    | ###      | h3, heading                           |
| Bullet List  | Unordered list                   | -        | bullet, list, ul                      |
| Ordered List | Numbered list                    | 1.       | ordered, number, list, ol             |
| Task List    | Checklist                        | []       | task, todo, checklist, checkbox       |
| Quote        | Blockquote                       | >        | quote, blockquote                     |
| Table        | 3x3 table                        | -        | table, grid                           |
| Code Block   | Syntax highlighting              | ```      | code, codeblock, pre                  |
| Math Block   | Display math rendered with KaTeX | $$       | math, equation, formula, latex, katex |
| Image        | Import an image into the note    | -        | image, photo, picture, media, asset   |
| Video        | Import a video into the note     | -        | video, movie, clip, mp4, media, asset |
| Divider      | Horizontal line                  | ---      | divider, hr, horizontal, rule, line   |

The image command remains visible but disabled with a "Coming soon" badge so the menu reflects
planned editor capabilities without exposing a broken entry point.

---

## Dependencies

| Package                                 | Purpose                                                                                     |
| --------------------------------------- | ------------------------------------------------------------------------------------------- |
| `@tiptap/react`                         | React bindings for Tiptap                                                                   |
| `@tiptap/pm`                            | ProseMirror core (peer dependency)                                                          |
| `@tiptap/starter-kit`                   | Essential nodes and marks                                                                   |
| `@tiptap/extension-table-row`           | Table row node                                                                              |
| `@tiptap/extension-table-header`        | Table header cell                                                                           |
| `@tiptap/extension-table-cell`          | Table cell node                                                                             |
| `@tiptap/extension-code-block-lowlight` | Syntax highlighting code blocks                                                             |
| `@tiptap/extension-placeholder`         | Empty editor placeholder                                                                    |
| `@tiptap/extension-task-list`           | Task list (checklist) support                                                               |
| `@tiptap/extension-task-item`           | Task list item node                                                                         |
| `@tiptap/extension-link`                | Link handling                                                                               |
| `@tiptap/extension-image`               | Base markdown image node used by `MaekImage`                                                |
| `dompurify`                             | Sanitizes the rendered DOCX DOM in place before it is shown                                 |
| `jszip`                                 | Reads OOXML package parts for PPTX preview                                                  |
| `katex`                                 | Inline and block math rendering                                                             |
| `lowlight`                              | Syntax highlighting engine                                                                  |
| `docx-preview`                          | Renders DOCX as Word-like pages (page size, margins, headers/footers) for read-only preview |
| `pdfjs-dist`                            | PDF rendering for preview tabs                                                              |
| `tiptap-markdown`                       | Markdown import/export                                                                      |
| `xlsx`                                  | Selected XLSX parsing bundled into a bounded utility-process worker                         |
| `yaml`                                  | Frontmatter validation and parsing helpers                                                  |
| `zustand`                               | State management                                                                            |

---

## Related Files (Outside Feature)

| File                                                      | Purpose                                                                                                                                 |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main/ipc/files.ts`                                   | IPC handlers for file operations                                                                                                        |
| `src/main/ipc/preview.ts`                                 | IPC handlers for view kinds, preview source loading and media streams                                                                   |
| `src/main/ipc/noteImages.ts`                              | IPC handlers for image dialogs, clipboard reads and note image import                                                                   |
| `src/main/ipc/session.ts`                                 | IPC handlers for tab session persistence, recent files and folded headings                                                              |
| `src/main/ipc/windows.ts`                                 | IPC handlers for windows, including preview pinch-zoom gating                                                                           |
| `src/main/fs/noteImageImport.ts`                          | Copies imported images and videos into note-local `.maek-assets/` folders                                                               |
| `src/main/preview/previewResolver.ts`                     | Maps previewable file paths to preview formats, renderer kinds, byte limits, and source metadata                                        |
| `src/main/maek/maekManager.ts`                            | `saveTabSession()`, `loadTabSession()` for `.maek/tabs.json` with support for session payload versions 1 and 2                          |
| `src/preload/index.ts`                                    | IPC bridge for file I/O, preview source reads, preview zoom gating, and image import dialogs                                            |
| `src/shared/types/`                                       | `files`, `preview`, `noteImages` and `session`: the request, result and saved-tab types                                                 |
| `src/shared/constants.ts`                                 | FILE/EDITOR/WINDOW IPC channel names, preview channels, and tab session channels                                                        |
| `src/renderer/features/explorer/stores/workspaceStore.ts` | fileOpenIntent subscription                                                                                                             |
| `src/renderer/layouts/MainLayout.tsx`                     | Editor panel container                                                                                                                  |

## View groups and retained previews

View groups store the current split composition separately from color tab groups.
The store (`tabStore`: `activateViewGroup`, `closeViewGroup`, `separateView`,
`separatePane`) arranges each view as a layout tree (`src/shared/layoutTree.ts`)
of up to four panes: any mix of side-by-side and stacked splits. Each view
remembers its panes, active pane and the sizes stored on every split node. Up to 50 views may be
saved. Each split group takes its sizes from `defaultLayout` only; panels pass no
numeric `defaultSize`, which react-resizable-panels v4 reads as pixels. The tab bar shows these views; the split menu edits the current view.

Documents and save sessions remain shared: the same file may appear in several
views without a second document buffer. Closing a view keeps its files open;
closing a file removes its references from every view. Rename/move updates all
view references. Session version 7 stores `viewGroups` with their `tree` and
`activeViewGroupId`; versions 1–6 still load their existing composition. Session
ownership across windows continues to control who writes `.maek/tabs.json`.

The global preview layer lazily creates each visited file/pane runtime. Switching
tabs or split layouts changes its placement and visibility, preserving its DOM
and iframe identity. Inactive previews are hidden and inert; HTML gets
`isActive=false`, which pauses recurring function intervals while preserving
save timeouts and requests. Closing a tab disposes its view and HTML mount.
Markdown editors retain the existing single-active-editor behavior.

Because previews sit in this layer, outside the library's panels, the library's
drag-time `pointer-events: none` does not reach HTML page iframes. An iframe runs
in its own process and would take the mouse once a separator drag crosses it, so
the drag stopped short of the page. A global rule (`global.css`) turns off iframe
pointer events while `[data-separator='active']` (split separators) or
`[data-resize-dragging]` (the sidebar resizer) is present. Hovering a separator
does not block the page. `npm run test:ui -- split-resize` drags both ways over HTML
pages in a real build with CDP mouse input.

Retention (`components/preview/retainedPreviewBudget.ts`) keeps at most eight
runtimes, 128 MiB of unique source bytes, and 256 MiB of source plus render
estimates. A source buffer shared by the cache and one or more views counts once.
Each pane reports its render estimate through `useReportRenderBytes`: canvas
pixels × 4 for shown PDF pages plus the PDF.js worker copy, the blob copy and
decoded pixels × 4 for images, and 2 bytes per character for rendered DOCX
markup, PPTX data, XLSX cells, and text. These are estimates; GPU textures, DOM
nodes and engine overhead are not counted.

Least recently used inactive views are evicted first. The count limit applies to
every format. The byte budgets evict only views that can be rebuilt from their
source (PDF, image, DOCX, PPTX, XLSX, text, code), so HTML keeps its iframe
identity and CSV its editor view. A CSV view with unsaved edits or a save in
progress is never evicted. Shown panes are never evicted; when they alone exceed
a budget the layer logs a warning. An evicted view releases its PDF document and
worker, object URLs, converted output, observers and its cached source (unless
another pane shows the same file), so a revisit reads the file again. CSV drafts,
selection and undo history live in the shared CSV session and survive eviction.
The source cache also holds at most eight entries/128 MiB and drops closed paths.

PDF pages are virtualized. Every page keeps a sized placeholder; only visible
pages and one page on each side get a canvas and text layer, with at most two
renders in flight per document. Pages leaving that range cancel their render and
release the canvas backing store. Page sizes are read in the background in
batches and the page at the top of the viewport stays in place while they
settle. Canvases are capped at 2^25 pixels (the PDF.js viewer limit) by lowering
the pixel ratio. A hidden PDF keeps placeholders, scroll position and zoom but no
canvases. The text layer uses the PDF.js text-layer rules in `editor.css`
(`.maek-pdf-text-layer`).

The PDF, DOCX and PPTX renderers (PDF.js, docx-preview, JSZip) are
separate chunks loaded the first time the format is shown
(`components/preview/previewRenderers.ts`); the existing loading and error views
cover the load. A failed chunk load is retried on the next open. CSV, image, text
and HTML previews stay in the main bundle.

SVG files use the image preview's inert `<img>` decoder/object URL, not inline SVG,
`object` or the HTML runtime. Script in an SVG is not executed in the app origin.

Regression commands: `node --test tests/unit/workspace-experience.test.mjs`,
`npm run test:ui -- workspace-experience` (isolated Electron fixture).
`npm run perf:resize` measures the resize and preview memory scenarios in an
isolated profile.

## Crash and large-document resilience

Document error boundaries wrap replaceable Markdown/preview views below session and
popup owners. Frontmatter inputs stay outside the Markdown boundary. Explicit retry
remounts only the failed view. Renderer termination is recorded in local, bounded,
rotating diagnostics and offers a native Reload/Close choice; reload does not promise
recovery of unsaved edits. Ordinary content changes do not reset the boundary.

Markdown admission returns a full editable snapshot with its baseline or a typed
blocked result with no partial content/baseline. The same policy applies to opens,
popups, reloads, restore, paste/drop and programmatic document growth. Dirty and
pending drafts survive a protected external reload as conflicts. Read queues and
session restoration bytes are bounded. Markdown rule setup precedes the first parse;
serialization caches only the latest immutable document per editor instance.

Embedded local images use generation-aware leases, bounded reads/source bytes and
pixel estimates. Final release revokes the Blob; abandoned reads never register a
Blob. Reopening reads fresh bytes. Existing file events invalidate images without
expanding watcher scope. Pixel limits apply after load and are not a decoder RSS cap.

XLSX bypasses the generic source-byte cache. A single app-wide utility-process
supervisor reads one requested sheet into a bounded model and terminates its heap.
The model distinguishes original extent from loaded extent, and copy is limited to
loaded cells. Row/column virtualization and geometry-based navigation preserve
absolute coordinates and per-sheet selection/scroll. CSV editing and HTML iframe
lifetimes retain their existing paths. Worker code bundles SheetJS for packaged runs.

`npm run test:ui -- render-recovery` covers crash recovery, error boundaries, and
large or damaged documents.

### Preview zoom controls

PDF, DOCX, PPTX, XLSX, images, and CSV support Cmd/Ctrl+wheel and trackpad
pinch over the content viewport. Ordinary wheel input continues scrolling.
Only the surface under the pointer changes scale; the application chrome stays
at its normal size. Consecutive wheel events preserve the content anchor on
both axes, including centered content.

Images use the shared file-header zoom controls, with Fit and Actual size
(original pixels at 100%) actions. Images initially fit the viewport without
upscaling small images. Fit follows viewport resizing until a manual scale is
chosen. All preview scales range from 10% to 800%. Wheel zoom changes scale by at most
10% per event, with finer increments for small trackpad deltas. Scale is retained per tab in the current window session.
CSV zoom scales the grid only; virtualization and column resizing account for
scale, while cell editing and selection continue to target the same cells.

Run `npm run test:ui -- preview-zoom` for isolated Electron checks covering modifier
wheel input, pinch events, pane isolation, anchoring, image controls, and CSV
virtualization, editing, and column resizing.

## Split view tabs

The tab bar shows view compositions. A single view shows one document; a split
view holds one document or an empty slot in each pane. Documents remain shared
sessions: two views of the same file use the same content and save baseline.

Tabs always switch the entire view, regardless of pane focus. In a split, use
**Change Note…** in a pane's actions menu (file header) to choose its replacement
directly, or drop a file or single tab in the middle of the pane.
Empty panes offer **Open Existing Note**. These actions keep the current layout
and other panes unchanged; replaced files remain available in tabs. Selecting a
file already visible in the split focuses its existing pane without duplication.
Empty-pane actions fill and center within their pane in every split layout.

The pane actions button (`LayoutPanelLeft` icon) in a pane's file header acts on that
pane only. **Change Note…** (splits only) opens the note picker for it. **Open to
Side** adds an empty pane to its right and opens the note picker for it. **Take
Out of Split** moves the pane into its own single tab; the grip menu and the tab
bar's **Take Out <file>** do the same. **Split into** divides the pane in place
into a preset shape (two or three columns or rows, 2×2): the note keeps the
first slot, the new slots start empty, and only this pane's share is divided, so
other panes keep their sizes. A split in the same direction flattens, so two
columns in a pane of a row become one more column. Options that would exceed
four panes are disabled. The six presets as whole-view layouts (`setSplitLayout`, which rebuilds
the tree evenly from the pane order) remain only as a store action.

Single tabs retain their filename-only style; split tabs show their preset icon (or a generic layout icon for a shape built by
hand) and constituent filenames in reading order. Three- and four-pane tabs
abbreviate additional occupied panes with a count. **Separate All** in a split
tab's context menu turns it into single tabs in reading order; the active note
keeps the tab.

Closing a tab closes its composition. Documents referenced by another view or a
popup remain open. Last-reference saves must all succeed before any composition
in a close operation is removed. Deleted files can close without saving: a clean
note closes immediately, while local edits use the same discard confirmation as
the save-problem banner's Close action. Cancel keeps the composition open without an error toast;
confirmed drafts stay in recently closed history. The tab context menu supports closing other
views, all views, or a color group. Cmd/Ctrl+1–9 selects views, Cmd/Ctrl+W closes
the current view, and Cmd/Ctrl+Shift+T reopens a recently closed composition.

`viewGroups` owns the tree, pane identity, focus and per-node sizes. Existing
`splitTree`, `splitLayout` (preset name or null), `splitPanes`, `activePaneId` and
`activeTabId` selectors
are readonly projections installed by `reconcileViewState` in the same store
transaction. They are not separately serialized. Document updates outside the
editor use `applyDocumentUpdate` so popup ownership and view references reconcile
through the same boundary.

Session metadata uses v7. Main parses legacy v1–v6 sessions with the shared Zod
contract, converts their preset layout and sizes to a tree without loss, retains
hidden documents as singles, and installs restored documents and views atomically
after bounded reads. A stored tree that does not match its panes falls back to an
even row. Before replacing older metadata it creates `.maek/tabs.json.pre-v7.bak`
without overwriting an existing backup. Older apps cannot read v7; restoring that
backup is required before downgrading.
Unsupported or malformed metadata is preserved instead of overwritten.

Scroll, preview scale, PDF position and Markdown selection use document-session
and pane identity. Non-active Markdown editors unmount; undo history does not
survive that unmount. Preview workers continue to use the existing retention
budget.

Verification: `node --test "tests/unit/view-group*.test.mjs"`, `npm run test:ui -- split-view-tabs`.
The UI harness uses a separate temporary Electron profile and synthetic files.

## Block appearance and actions

Math previews, images and Mermaid diagrams sit flat on the document. Code sources use the shared monospaced font and soft theme background. Math edit/done and code copy/source actions use flat 28px controls and reveal on keyboard focus. Inline math also opens with Enter or Space when focused. Checklists and table selections follow the chosen key color; parse errors use the destructive token.

## Pane drag and drop

Top tabs always select a complete view. Drag a workspace file or registered
database folder from Explorer onto a pane to open or replace its note. A note
already visible in that view focuses its existing pane. Displaced documents
remain available through other views or a preserved single tab; no file moves
on disk.

Each pane has a middle and four edge bands (35% of the pane, 40–320px, so the
middle 30% stays center; an edge holds for 8px past its band). Dropping a single tab or an Explorer file on
an edge splits that pane in that direction and puts the note in the new pane
(`Split left/right/up/down`); a split holds at most four panes. Dropping a
single tab moves it out of the tab bar (Option, or Ctrl on Windows, keeps it);
the document session is reused, not reloaded or closed. In the middle of a split
pane a single tab replaces the note; on a single view the middle is refused with
`Drop on an edge to split`. Split tabs and tab groups only reorder in the tab bar.

The grip beside a pane title moves it into an empty slot or swaps two occupied
panes in the middle, and on an edge moves the pane there (`Move left/…`, allowed
even at four panes). Clicking the grip opens the same move/swap actions as a
keyboard-accessible menu, plus **Take Out of Split**; `Change Note…` remains available
for choosing a replacement. A split tab's context menu in the tab bar lists
**Take Out <file>** for each occupied pane, which moves that pane into its own
single tab without opening the split first (**Separate All** splits every pane). Pane IDs and document sessions move together.

During an internal drag, a temporary receiver above retained previews also
covers HTML iframes. Hover only previews the action: the preview region (whole
pane, or the half an edge drop would create) with a key-color fill and outline,
the new divider line, and a card that follows the pointer with the note name and
the action (`Split right`, `Move up`, …). Nothing else is drawn over the panes;
the dragged pane only gets a dashed outline. Pane grip and single-tab drags hide
the native drag ghost so the card stands in for the dragged item anywhere in the
window; Explorer drags keep their own preview and show the card over panes. The
outline eases from the whole pane to the half over 320ms and the divider grows
from its middle. `Focus existing pane` highlights the actual destination. External OS
files and document-body drags keep their existing behavior; tab and tab-group
drags remain owned by the tab bar.

Drop reuses the preview resolver, flushes relevant edit buffers, revalidates the
workspace and composition after reads, and commits once. Invalid drafts, failed
reads and stale requests keep the composition intact. Escape, window blur,
source removal and view/workspace changes release the temporary layer. Pending
operations lock further drops, and failures use the existing error toast.

Verification includes `npm run test:ui -- pane-drag` (native Arborist/iframe bridge),
`npm run test:ui -- split-view-tabs` (real Explorer rows, native grip/file drops,
keyboard alternatives and service races), and
`npm run test:ui -- workspace-experience` (actual retained HTML runtime and
physical size preservation across swaps).
