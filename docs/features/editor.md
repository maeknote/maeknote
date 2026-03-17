# Editor Feature

> Tiptap-based text editor with tab system implementation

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
│  │  │ TitleBar + Breadcrumb                                       ││    │
│  │  └─────────────────────────────────────────────────────────────┘│    │
│  │  ┌─────────────────────────────────────────────────────────────┐│    │
│  │  │ EditorPane (Tiptap)                                         ││    │
│  │  │  ┌──────────────┐ ┌────────────────────────────────────────┐││    │
│  │  │  │BubbleToolbar │ │ Content Area                           │││    │
│  │  │  │ + LinkInput  │ │  - Headings (H1-H3)                    │││    │
│  │  │  └──────────────┘ │  - Tables (grip handles + context menu)│││    │
│  │  │  ┌──────────────┐ │  - Code blocks (syntax highlighting)   │││    │
│  │  │  │LinkHoverMenu │ │  - Task lists (checklists)             │││    │
│  │  │  │(+copy link)  │ │  - Slash command menu (/)              │││    │
│  │  │  └──────────────┘ │  - Typography rules (→, ←)             │││    │
│  │  │                   └────────────────────────────────────────┘││    │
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
     │                    │                        │                     │ IPC: readFile
     │                    │                        │                     │──────────────>
     │                    │                        │                     │
     │                    │                        │                     │ <── content
     │                    │                        │                     │
     │                    │                        │                     │ tabStore.openTab()
     │                    │                        │                     │──────────>
     │                    │                        │                     │
     │<──────────────────── UI Update: Display content in editor ────────────────────────
```

### 2. Tab Lifecycle Flow (Preview / Pinned)

```
┌──────────────────────────────────────────────────────────────────────────┐
│                           Tab States                                      │
│                                                                          │
│   ┌─────────────┐  Double-click ┌─────────────┐                          │
│   │   PREVIEW   │ ─────────────>│   PINNED    │                          │
│   │  (temporary)│  or edit      │ (permanent) │                          │
│   │             │               │             │                          │
│   │ • Replaced  │               │ • Remains   │                          │
│   │   by next   │               │   in tab bar│                          │
│   │   preview   │               │ • Tracks    │                          │
│   └─────────────┘               │   dirty     │                          │
│                                 │   state     │                          │
│                                 └─────────────┘                          │
│   Single click: Opens as preview tab                                     │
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
│   CLEAN TAB (content === savedContent):                                 │
│   → Silent reload: reloadContent(id, diskContent)                       │
│                                                                          │
│   DIRTY TAB (content !== savedContent):                                 │
│   → Toast: "{name} modified externally" with [Reload] action button    │
│   → User clicks Reload → reloadContent(id, diskContent)                │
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
       │                    │ updateContent()    │                    │
       │                    │───────────────────>│                    │
       │                    │                    │                    │
       │                    │                    │ content !==        │
       │                    │                    │ savedContent?      │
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
│   workspaceStore rootPath change → loadTabSession() → readFile for each  │
│   persisted tab → openTab() in original order → setActiveTab()           │
│                                                                          │
│   WORKSPACE SWITCH (useTabBridge):                                       │
│   rootPath change → save current tabs → closeAllTabs() → restore new    │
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
│  tabs: TabItem[]                │  openTab(id, name, parentName,        │
│  activeTabId: string | null     │         content, isPreview, viewKind?)│
│  scrollPositionsByTabId:        │  closeTab(id)                         │
│    Record<string, number>       │  closeTabs(ids)                       │
│                                 │  setActiveTab(id)                     │
│                                 │  pinTab(id)                           │
│                                 │  updateContent(id, content)           │
│                                 │  markSaved(id, content)               │
│                                 │  reloadContent(id, content)           │
│                                 │  renameTab(oldId, newId, newName)     │
│                                 │  rebasePaths(oldPrefix, newPrefix)    │
│                                 │  updateScrollPosition(id, scrollTop)  │
│                                 │  reorderTabs(from, to)                │
│                                 │  closeAllTabs()                       │
│                                 │  getTabsUnderPath(pathPrefix)         │
│                                 │  getSessionSnapshot()                 │
├─────────────────────────────────┴───────────────────────────────────────┤
│  TabItem = {                                                             │
│    id: string,             // Absolute file path (unique ID)            │
│    name: string,           // Filename with extension                   │
│    parentName: string,     // Parent folder name (for disambiguation)   │
│    content: string,        // Current editor content (markdown)         │
│    savedContent: string,   // Content at last save (for dirty detection)│
│    viewKind: 'editor' | 'unsupported',                                  │
│    isPreview: boolean,     // Preview tab (replaced by next preview)    │
│  }                                                                       │
├─────────────────────────────────────────────────────────────────────────┤
│  Selector Hooks (Optimized re-rendering)                                 │
│  ──────────────────────────────────────                                  │
│  useTabs(), useActiveTabId(), useActiveTab(), useTabScrollTop(),        │
│  useDuplicateNames()                                                     │
└─────────────────────────────────────────────────────────────────────────┘
```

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

## Component Hierarchy

```
Editor.tsx (Orchestrator)
├── TabBar.tsx                     # Tab strip with drag-drop reordering
│   ├── Tab.tsx                    # Individual tab (preview, pinned, dirty state)
│   └── NewNoteMenu.tsx            # File create/open dropdown
├── TitleBar.tsx                   # Editable filename in editor header
├── Breadcrumb.tsx                 # File path display
├── FilePicker.tsx                 # Open existing file modal
└── EditorPane.tsx                 # Tiptap editor wrapper (throttled scroll tracking)
    ├── BubbleToolbar.tsx          # Floating toolbar on text selection
    │   ├── Bold / Italic / Strikethrough / Code buttons
    │   ├── Link button -> LinkInput.tsx (URL input)
    │   ├── Heading selector (H1-H3)
    │   └── "Add to Chat" button (⌘L) -> sends snippet + opens right panel
    ├── LinkHoverMenu.tsx          # Link hover popup (URL + copy/edit/unlink)
    ├── CodeBlockView.tsx          # Custom code block (language selector + copy button)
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
| `components/Tab.tsx` | Individual tab (preview badge, dirty indicator) |
| `components/TitleBar.tsx` | Editable filename in editor header |
| `components/Breadcrumb.tsx` | File path breadcrumb display |
| `components/NewNoteMenu.tsx` | File create/open dropdown menu |
| `components/FilePicker.tsx` | Open existing file modal |
| `components/EditorPane.tsx` | Tiptap initialization, content rendering, throttled scroll tracking/restore |
| `components/bubble-toolbar/BubbleToolbar.tsx` | Floating toolbar on selection (opens right panel on "Add to Chat") |
| `components/bubble-toolbar/LinkInput.tsx` | URL input for link insertion |
| `components/code-block/CodeBlockView.tsx` | Custom code block with language selector dropdown and copy button |
| `components/code-block/index.ts` | Barrel export for CodeBlockView |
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
| `hooks/useGlobalShortcuts.ts` | Global keyboard shortcuts (⌘N, ⌘O, ⌘W, ⌘[, ⌘], ⌘1-9) |
| `hooks/useTestFile.ts` | Dev helper for test markdown file |
| `stores/tabStore.ts` | Zustand - tab state, preview/pinned lifecycle, scroll position map, path rebasing, session snapshot |
| `utils/editorSelection.ts` | Extract selected text with line numbers from Tiptap editor |
| `stores/tableStore.ts` | Zustand - table UI state (grips, menu, hover) |
| `extensions/index.ts` | Extension registry (getEditorExtensions) |
| `extensions/code-block/index.ts` | MaekCodeBlock extension (CodeBlockLowlight + ReactNodeViewRenderer) |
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
| `fs:file:read` | R->M | Read file content with markdown capability detection (`kind: 'markdown' | 'unsupported'`) |
| `fs:file:write` | R->M | Write file content |
| `fs:file:move` | R->M | Rename file (move to new name in same directory) |
| `fs:file:contentChanged` | M->R | External file content modification notification |
| `tabs:session:save` | R->M | Save tab session to `.maek/tabs.json` |
| `tabs:session:load` | R->M | Load tab session from `.maek/tabs.json` |

> R->M: Renderer to Main

---

## Tiptap Extensions

| Extension | Package | Configuration |
|-----------|---------|---------------|
| StarterKit | `@tiptap/starter-kit` | `heading: { levels: [1, 2, 3] }`, `codeBlock: false`, `dropcursor: false` |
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
| Numbered List | Numbered list | 1. | ordered, number, list, ol |
| Task List | Checklist | [] | task, todo, checklist, checkbox |
| Blockquote | Quote block | > | quote, blockquote |
| Table | 3x3 table | - | table, grid |
| Code Block | Syntax highlighting | ``` | code, codeblock, pre |
| Divider | Horizontal line | --- | divider, hr, horizontal, rule, line |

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
| `lowlight` | Syntax highlighting engine |
| `tiptap-markdown` | Markdown import/export |
| `zustand` | State management |

---

## Related Files (Outside Feature)

| File | Purpose |
|------|---------|
| `src/main/index.ts` | IPC handlers for file operations and tab session persistence |
| `src/main/maek/maekManager.ts` | `saveTabSession()`, `loadTabSession()` for `.maek/tabs.json` |
| `src/preload/index.ts` | IPC bridge (readFile, writeFile, moveFile, saveTabSession, loadTabSession) |
| `src/shared/types.ts` | ReadFileResult, WriteFileResult, MoveFileResult, TabSession, PersistedTab types |
| `src/shared/constants.ts` | FILE_READ, FILE_WRITE, FILE_MOVE, TABS_SAVE_SESSION, TABS_LOAD_SESSION channels |
| `src/renderer/features/explorer/stores/workspaceStore.ts` | fileOpenIntent subscription |
| `src/renderer/features/chat/stores/fileContextStore.ts` | Target store for "Add to Chat" snippet action |
| `src/renderer/layouts/MainLayout.tsx` | Editor panel container |
