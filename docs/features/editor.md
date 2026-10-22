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
│  │  │ TitleBar (48px file header: path, name, actions slot)       ││    │
│  │  │ FrontmatterPanel (optional YAML editor)                     ││    │
│  │  └─────────────────────────────────────────────────────────────┘│    │
│  │  ┌─────────────────────────────────────────────────────────────┐│    │
│  │  │ EditorPane (Tiptap)                                         ││    │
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
│  │  │  - DOCX HTML document preview                              ││    │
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

### 3. Save Flow (Manual + Auto-Save)

```
┌──────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│   User   │     │  EditorPane  │     │  Editor.tsx  │     │     IPC      │
└────┬─────┘     └──────┬───────┘     └──────┬───────┘     └──────┬───────┘
     │                  │                    │                    │
     │  Cmd+S           │                    │                    │
     │─────────────────>│                    │                    │
     │                  │                    │                    │
     │                  │ getMarkdown()      │                    │
     │                  │────────────────────│                    │
     │                  │                    │                    │
     │                  │ onSave(markdown)   │                    │
     │                  │───────────────────>│                    │
     │                  │                    │                    │
     │                  │                    │ setStatus('saving')│
     │                  │                    │──────────>         │
     │                  │                    │                    │
     │                  │                    │ composeMarkdownFile│
     │                  │                    │ (frontmatter+body) │
     │                  │                    │ writeFile()        │
     │                  │                    │───────────────────>│
     │                  │                    │                    │
     │                  │                    │ <─── success       │
     │                  │                    │                    │
     │                  │                    │ markSaved()        │
     │                  │                    │ setStatus('saved') │
     │                  │                    │──────────>         │
     │                  │                    │                    │
     │                  │                    │ (1.5s) status→idle │
```

### 3b. Auto-Save Flow (useAutoSave)

```
┌──────────────────────────────────────────────────────────────────────────┐
│                       Auto-Save (useAutoSave hook)                        │
│                                                                          │
│   TRIGGERS:                                                              │
│   1. Content change → 1.5s debounce → saveTabIfDirty(activeTab)         │
│   2. Tab switch → immediately save previous tab (silently)              │
│   3. Window blur → immediately save active tab (silently)               │
│   4. beforeunload → save all dirty tabs (fire-and-forget)               │
│                                                                          │
│   STATUS DISPLAY (autoSaveStore → TabBar SaveStatus):                   │
│   idle → "⌘S to save"                                                   │
│   saving → "Saving..."                                                   │
│   saved → "Saved" (reverts to idle after 1.5s)                          │
│                                                                          │
│   DEDUP: If Cmd+S already saved, debounce re-checks dirty state        │
│          before writing → no duplicate writes.                           │
│                                                                          │
│   SEMANTIC-CHANGE GUARD (silent-dirty mitigation):                      │
│   Tiptap's markdown round-trip can normalize whitespace, bullet glyphs, │
│   and heading styles, leaving `bodyContent !== savedBodyContent` even   │
│   when the user has not edited anything. saveTabIfDirty calls           │
│   hasSemanticChangeFromDisk(tab) and, when there is no semantic delta   │
│   vs the on-disk file, calls markSaved(id) WITHOUT writing — preserving │
│   the original formatting on disk and avoiding spurious "Saved" flashes.│
└──────────────────────────────────────────────────────────────────────────┘
```

### 3c. External File Sync Flow (useExternalFileSync)

```
┌──────────────────────────────────────────────────────────────────────────┐
│                  External File Sync (useExternalFileSync hook)            │
│                                                                          │
│   TRIGGER: Main process detects file content change (chokidar 'change') │
│   IPC: fs:file:contentChanged → Renderer                                │
│                                                                          │
│   SELF-WRITE FILTER (Main):                                             │
│   App's own writes are tracked in recentSelfWrites set (2s TTL)         │
│   → chokidar change events for self-writes are suppressed               │
│                                                                          │
│   DISK CACHE REFRESH:                                                    │
│   Every change event calls setDiskFileContent(id, rawDisk) so the       │
│   semantic-change guard (hasSemanticChangeFromDisk) keeps comparing      │
│   against current disk bytes for subsequent autosaves.                  │
│                                                                          │
│   CLEAN TAB (composed markdown === last saved file):                    │
│   → Silent reload: reloadContent(id, parsedPayload)                     │
│                                                                          │
│   DIRTY TAB (body or frontmatter changed):                              │
│   → Toast: "{name} modified externally" with [Reload] action button    │
│   → User clicks Reload → reloadContent(id, parsedPayload)              │
└──────────────────────────────────────────────────────────────────────────┘
```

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
│   tabStore change → 1s debounce → getSessionSnapshot()                   │
│   (includes collapsed heading keys per tab) → saveTabSession             │
│                                   → .maek/tabs.json                      │
│                                                                          │
│   RESTORE (on workspace load):                                           │
│   workspaceStore rootPath change → loadTabSession() → resolveTabOpenPayload() │
│   for each persisted tab → openTab() + restore collapsed headings        │
│   in original order → setActiveTab()                                     │
│                                                                          │
│   WORKSPACE SWITCH (useTabBridge):                                       │
│   rootPath change → save current tabs → closeAllTabs() → restore new    │
│                                                                          │
│   RECENTLY CLOSED HISTORY:                                               │
│   closeTab() snapshots tab + scrollTop in-memory (max 20)               │
│   → ⌘⇧T calls reopenLastClosedTab()                                      │
└──────────────────────────────────────────────────────────────────────────┘
```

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
│                                 │  markSaved(id)                       │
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

```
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
```

---

## Tab Bar Appearance

The tab bar keeps its behavior (drag reordering, tab groups, split layout menu,
save status) and matches the sidebar visually:

- The bar is `h-[38px] bg-warm-vellum` with no bottom line, so it reads as part
  of the chrome around the document area.
- Each tab is a sidebar-row pill: `h-7 px-2 rounded-md text-sm`, max 240px.
  Active: `bg-maek-red/10 text-maek-red`. Inactive: `text-neutral-ink` with
  `hover:bg-surface-overlay`. Ephemeral tabs are italic.
- Names use `FileNameLabel` (muted extension; `Database` / `Meeting` labels).
  There are no file type icons; workspace settings tabs keep their logo.
  Duplicate names still show the parent folder in small muted text.
- A dirty tab shows a red dot that turns into the close button on hover.
- Short `border-subtle` dividers appear only between inactive items.
- Tab groups have no border: the group color is mixed at 8% into the bar (16%
  for a collapsed group holding the active tab). The group name uses the group
  color.
- `+`, the split layout button, and the panel toggles use `icon-button` /
  `sidebar-toggle-button`.
- In the single-pane layout the active pane has no outline, so the document
  meets the tab bar without a line. Split layouts keep the outline.

---

## Component Hierarchy

```
Editor.tsx (Orchestrator)
├── TabBar.tsx                     # Tab strip with drag-drop reordering
│   ├── Tab.tsx                    # Individual tab pill (preview, pinned, dirty state)
│   └── NewNoteMenu.tsx            # File create/open dropdown
├── TitleBar.tsx                   # Shared 48px file header for every viewer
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
    ├── MathInlineView.tsx         # Inline math node view
    ├── MathBlockView.tsx          # KaTeX-backed block math node view
    ├── TableOverlay.tsx           # Table controls container
    │   ├── RowGrip.tsx            # Row handle (left)
    │   ├── ColumnGrip.tsx         # Column handle (top)
    │   ├── TableAddButtons.tsx    # Add row/column at edges
    │   └── TableContextMenu.tsx   # Right-click menu (add/delete row/column)
    └── SlashMenu.tsx              # Command palette (SlashCommand extension)
        └── SlashMenuItem.tsx      # Individual command (icon, title, description)
```

---

## File Reference

| File | Purpose |
|------|---------|
| `Editor.tsx` | Main orchestrator, tab bridge, save/rename handlers |
| `components/TabBar.tsx` | Tab strip, drag-drop reordering, sidebar toggle, context-aware new note |
| `components/Tab.tsx` | Individual tab (ephemeral state, dirty indicator) |
| `components/TitleBar.tsx` | Shared 48px file header: folder path, inline rename (fixed extension or Database/Meeting label), format action slot, Markdown copy and properties toggle, Source/Properties switch |
| `components/Breadcrumb.tsx` | Parent folder buttons inside the header; click reveals the folder in the tree |
| `components/file-header/useFileRename.ts` | Enter commits, Escape reverts without committing, blur commits, failure rolls back |
| `components/file-header/FileHeaderSlot.tsx` | `FileHeaderActions` portals format actions (PDF page/zoom, text wrap/copy) into the header; renders inline when there is no header |
| `components/FrontmatterPanel.tsx` | Properties or raw YAML body shown when expanded from the header; invalid YAML always shows raw source |
| `components/HeadingRail.tsx` | 2rem marker rail that expands to a 12.5rem opaque H1–H3 outline on hover or keyboard focus; `aria-current` marks the active heading; reduced-motion disables transitions |
| `components/NewNoteMenu.tsx` | File create/open dropdown menu |
| `components/FilePicker.tsx` | Open existing file modal |
| `components/EditorPane.tsx` | Tiptap initialization, markdown editing, keyboard shortcuts, throttled scroll tracking |
| `components/image/ImageView.tsx` | Image node view with blob-URL rendering, session-scoped resize handles, and inline delete button |
| `components/math-inline/MathInlineView.tsx` | Inline math node view with edit/preview toggle |
| `components/preview/DocumentViewer.tsx` | Shared read-only preview shell with glass background, right-aligned page controls, and zoom controls |
| `components/preview/PreviewPane.tsx` | Read-only preview router for supported non-markdown formats |
| `components/preview/ImagePreviewPane.tsx` | Read-only image preview for PNG/JPG/JPEG/GIF/WEBP files |
| `components/preview/PdfPreviewPane.tsx` | PDF.js-backed paged document preview with text layer, page navigation, and zoom |
| `components/preview/DocxPreviewPane.tsx` | Mammoth + DOMPurify document preview rendered inside the shared preview shell with zoom controls |
| `components/preview/SheetPreviewPane.tsx` | CSV/XLSX read-only table preview rendered inside the shared preview shell with zoom controls |
| `components/preview/PptxFlatPreviewPane.tsx` | Flat PPTX slide preview built from OOXML parts and rendered inside the shared preview shell |
| `components/preview/TextPreviewPane.tsx` | Read-only text and code preview with syntax highlighting, wrapping toggle, and copy action |
| `components/preview/HtmlPreviewPane.tsx` | Sandboxed iframe preview for HTML pages on per-page `maek-preview://` origins, with the save permission banner and lock button |
| `components/preview/useAnchoredPreviewZoom.ts` | Trackpad pinch / Ctrl+wheel anchored zoom for preview surfaces that opt into shared zoom state |
| `components/bubble-toolbar/BubbleToolbar.tsx` | Floating toolbar on selection (marks, link, link to note) |
| `components/bubble-toolbar/LinkInput.tsx` | URL input for link insertion |
| `components/code-block/CodeBlockView.tsx` | Custom code block with language selector dropdown and copy button |
| `components/code-block/index.ts` | Barrel export for CodeBlockView |
| `components/math-inline/index.ts` | Barrel export for MathInlineView |
| `components/math-block/MathBlockView.tsx` | Block math node view with editable LaTeX source and KaTeX preview |
| `components/link-hover-menu/LinkHoverMenu.tsx` | Link hover popup (copy/edit/unlink) |
| `components/slash-menu/SlashMenu.tsx` | Command palette menu |
| `components/slash-menu/SlashMenuItem.tsx` | Individual command item |
| `components/table/TableOverlay.tsx` | Table controls container |
| `components/table/RowGrip.tsx` | Row resize/action handle |
| `components/table/ColumnGrip.tsx` | Column resize/action handle |
| `components/table/TableAddButtons.tsx` | Add row/column buttons |
| `components/table/TableContextMenu.tsx` | Table context menu |
| `hooks/useTabBridge.ts` | Explorer fileOpenIntent -> tab system bridge (saves tabs on workspace switch) |
| `hooks/useTabPersistence.ts` | Tab session save (debounced + beforeunload) and restore from `.maek/tabs.json` |
| `hooks/useAutoSave.ts` | Auto-save hook (debounce, tab switch, blur, beforeunload) + `useAutoSaveStore` |
| `hooks/useExternalFileSync.ts` | Detects external file modifications and reloads/notifies open tabs |
| `hooks/useHeadingCollapseSync.ts` | Restores collapsed heading state on editor mount and syncs plugin state changes back to the heading collapse store |
| `hooks/useGlobalShortcuts.ts` | Global keyboard shortcuts (⌘N, ⌘P/⌘O, ⌘W, ⌘⇧T, ⌘[, ⌘1-9) |
| `stores/tabStore.ts` | Zustand - tab state, preview/pinned lifecycle, scroll position map, recently closed history, path rebasing, session snapshot, three-tier disk/saved/current content tracking (`diskFileContent` / `diskNormalizedBody` / `savedBodyContent`) with `rebaseSaved` and `setDiskFileContent` actions |
| `stores/headingCollapseStore.ts` | Zustand - per-tab collapsed heading keys, synced to tab session persistence |
| `stores/imageResizeStore.ts` | Zustand - session-scoped image resize widths keyed by `notePath::src` |
| `services/noteImageImport.ts` | Renderer-side note image import plumbing and placeholder-anchor helpers |
| `utils/editorSelection.ts` | Extract selected text with line numbers from Tiptap editor |
| `utils/frontmatter.ts` | Split/compose markdown frontmatter, validation, dirty detection helpers, `hasSemanticChangeFromDisk` (silent-dirty guard) |
| `utils/mathPreview.ts` | Shared KaTeX preview renderer for inline and block math |
| `utils/openFileTab.ts` | Resolves editor/preview/unsupported tab payloads |
| `stores/tableStore.ts` | Zustand - table UI state (grips, menu, hover) |
| `extensions/index.ts` | Extension registry (getEditorExtensions) |
| `extensions/code-block/index.ts` | MaekCodeBlock extension (CodeBlockLowlight + ReactNodeViewRenderer) |
| `extensions/heading/index.ts` | `MaekHeading` extension with collapsible top-level section decorations and restore meta support |
| `extensions/heading/headingKeys.ts` | Content-based heading key generation for position-independent collapse persistence |
| `extensions/image/index.ts` | `MaekImage` markdown image extension with insertion placeholders and fallback node view |
| `extensions/math-inline/index.ts` | Inline math markdown parse/serialize + node view registration |
| `extensions/math-block/index.ts` | Math block markdown parse/serialize + node view registration |
| `extensions/taskListInputRule.ts` | Custom input rule for task lists |
| `extensions/typographyRules.ts` | Typography auto-replacements (`->` → `→`, `<-` → `←`) |
| `extensions/slash-command/slashCommand.ts` | Slash command Tiptap extension |
| `extensions/slash-command/slashCommandItems.ts` | Command definitions |
| `extensions/table/MaekTable.ts` | Custom table extension |
| `extensions/table/tableCommands.ts` | Table action commands |
| `utils/displayName.ts` | Filename formatting utility |
| `utils/fileIcons.ts` | File type icon mapping |
| `styles/editor.css` | Editor CSS (tables, code blocks, menus, links) |
| `types.ts` | TypeScript interfaces (TabItem, TableInfo, etc.) |

---

## IPC Channels

| Channel | Direction | Purpose |
|---------|-----------|---------|
| `fs:file:read` | R->M | Read text/markdown content for editing |
| `fs:file:getViewKind` | R->M | Resolve whether a path opens as `editor`, `preview`, or `unsupported` |
| `fs:file:readPreviewSource` | R->M | Read preview bytes plus resolved renderer metadata for supported preview formats |
| `fs:file:write` | R->M | Write file content |
| `fs:file:move` | R->M | Rename file (move to new name in same directory) |
| `fs:file:contentChanged` | M->R | External file content modification notification |
| `window:setPinchZoomEnabled` | R->M | Temporarily allow native pinch gestures for preview zoom surfaces |
| `editor:openImageDialog` | R->M | Open native image picker rooted near the current note |
| `editor:readClipboardSources` | R->M (sync) | Read clipboard image/file references for note image import flows |
| `editor:importNoteImages` | R->M | Copy note-local images into `assets/` and return relative paths |
| `tabs:session:save` | R->M | Save tab session to `.maek/tabs.json` |
| `tabs:session:load` | R->M | Load tab session from `.maek/tabs.json` |

> R->M: Renderer to Main

---

## Tiptap Extensions

| Extension | Package | Configuration |
|-----------|---------|---------------|
| StarterKit | `@tiptap/starter-kit` | `heading: false`, `codeBlock: false`, `dropcursor: { color: 'var(--color-accent)', width: 2 }` |
| MaekHeading | Custom (`heading/index.ts`) | Restricts headings to H1-H3 and adds collapsible section toggles via ProseMirror decorations |
| Placeholder | `@tiptap/extension-placeholder` | `"Type '/' for commands..."` |
| Markdown | `tiptap-markdown` | `html: true`, `transformPastedText: true` (preserves non-serializable pasted table HTML instead of degrading to `[table]`) |
| TaskList | `@tiptap/extension-task-list` | - |
| TaskItem | `@tiptap/extension-task-item` | `nested: true` |
| TaskListShortcut | Custom (`taskListInputRule.ts`) | Input rule for task list creation |
| MaekTable | Custom (`table/MaekTable.ts`) | No manual column resize |
| TableRow | `@tiptap/extension-table-row` | - |
| TableHeader | `@tiptap/extension-table-header` | - |
| TableCell | `@tiptap/extension-table-cell` | - |
| MaekCodeBlock | Custom (`code-block/index.ts`) | Extends `CodeBlockLowlight` with `ReactNodeViewRenderer(CodeBlockView)` — language selector dropdown, copy button, `lowlight` for common languages, default: `plaintext` |
| MathInline | Custom (`math-inline/index.ts`) | Parses `$...$` inline math, inserts editable inline KaTeX atoms, serializes back to Markdown |
| MathBlock | Custom (`math-block/index.ts`) | Parses `$$...$$` blocks, supports the `$$ ` input rule and `Mod-Alt-M`, renders editable KaTeX preview blocks |
| MaekImage | `@tiptap/extension-image` extended in `image/index.ts` | Markdown image node with blob-URL rendering, interactive resize handles, and inline delete |
| Link | `@tiptap/extension-link` | `openOnClick: false`, `autolink: true`, `linkOnPaste: true` |
| TypographyRules | Custom (`typographyRules.ts`) | Input rules: `->` → `→`, `<-` → `←` |
| SlashCommand | Custom (`slash-command/slashCommand.ts`) | Triggered by `/`, renders command palette |

### Slash Command Items

| Command | Description | Shortcut | Search Terms |
|---------|-------------|----------|--------------|
| Heading 1 | Large heading | # | h1, heading, title |
| Heading 2 | Medium heading | ## | h2, heading, subtitle |
| Heading 3 | Small heading | ### | h3, heading |
| Bullet List | Unordered list | - | bullet, list, ul |
| Ordered List | Numbered list | 1. | ordered, number, list, ol |
| Task List | Checklist | [] | task, todo, checklist, checkbox |
| Quote | Blockquote | > | quote, blockquote |
| Table | 3x3 table | - | table, grid |
| Code Block | Syntax highlighting | ``` | code, codeblock, pre |
| Math Block | Display math rendered with KaTeX | $$ | math, equation, formula, latex, katex |
| Image | Temporarily disabled in the slash menu | - | image, photo, picture, media, asset |
| Divider | Horizontal line | --- | divider, hr, horizontal, rule, line |

The image command remains visible but disabled with a "Coming soon" badge so the menu reflects
planned editor capabilities without exposing a broken entry point.

---

## Dependencies

| Package | Purpose |
|---------|---------|
| `@tiptap/react` | React bindings for Tiptap |
| `@tiptap/pm` | ProseMirror core (peer dependency) |
| `@tiptap/starter-kit` | Essential nodes and marks |
| `@tiptap/extension-table-row` | Table row node |
| `@tiptap/extension-table-header` | Table header cell |
| `@tiptap/extension-table-cell` | Table cell node |
| `@tiptap/extension-code-block-lowlight` | Syntax highlighting code blocks |
| `@tiptap/extension-placeholder` | Empty editor placeholder |
| `@tiptap/extension-task-list` | Task list (checklist) support |
| `@tiptap/extension-task-item` | Task list item node |
| `@tiptap/extension-link` | Link handling |
| `@tiptap/extension-image` | Base markdown image node used by `MaekImage` |
| `dompurify` | Sanitizes generated DOCX HTML before rendering |
| `jszip` | Reads OOXML package parts for PPTX preview |
| `katex` | Inline and block math rendering |
| `lowlight` | Syntax highlighting engine |
| `mammoth` | DOCX to HTML conversion for read-only preview |
| `pdfjs-dist` | PDF rendering for preview tabs |
| `tiptap-markdown` | Markdown import/export |
| `xlsx` | CSV/XLSX parsing for read-only table preview |
| `yaml` | Frontmatter validation and parsing helpers |
| `zustand` | State management |

---

## Related Files (Outside Feature)

| File | Purpose |
|------|---------|
| `src/main/index.ts` | IPC handlers for file operations, preview source loading, image import plumbing, preview pinch-zoom gating, and tab session persistence |
| `src/main/fs/noteImageImport.ts` | Copies dropped/pasted/picked images into note-local `assets/` folders |
| `src/main/preview/previewResolver.ts` | Maps previewable file paths to preview formats, renderer kinds, byte limits, and source metadata |
| `src/main/maek/maekManager.ts` | `saveTabSession()`, `loadTabSession()` for `.maek/tabs.json` with support for session payload versions 1 and 2 |
| `src/preload/index.ts` | IPC bridge for file I/O, preview source reads, preview zoom gating, and image import dialogs |
| `src/shared/types.ts` | ReadFileResult, preview format/renderer contracts, note-image import types, TabSession, PersistedTab types |
| `src/shared/constants.ts` | FILE/EDITOR/WINDOW IPC channel names, preview channels, and tab session channels |
| `src/renderer/features/explorer/stores/workspaceStore.ts` | fileOpenIntent subscription |
| `src/renderer/layouts/MainLayout.tsx` | Editor panel container |
