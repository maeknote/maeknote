# Editor Feature

> Tiptap 기반 텍스트 에디터 및 탭 시스템 구현 문서

---

## System Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│                              Renderer Process                            │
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
│  │  │  │ + LinkInput  │ │  - Headings (H1-H3)                   │││    │
│  │  │  └──────────────┘ │  - Tables (grip handles + context menu)│││    │
│  │  │  ┌──────────────┐ │  - Code Blocks (syntax highlight)     │││    │
│  │  │  │LinkHoverMenu │ │  - Task Lists (checklists)            │││    │
│  │  │  └──────────────┘ │  - Slash Command Menu (/)             │││    │
│  │  │                   └────────────────────────────────────────┘││    │
│  │  └─────────────────────────────────────────────────────────────┘│    │
│  └─────────────────────────────────────────────────────────────────┘    │
│                                                                          │
│  ┌───────────────────────┐     ┌─────────────────────────────────┐      │
│  │        Hooks          │     │           Stores (Zustand)       │      │
│  │  ┌─────────────────┐  │     │  ┌─────────────┐ ┌───────────┐  │      │
│  │  │ useTabBridge    │  │◄───►│  │  tabStore   │ │tableStore │  │      │
│  │  │ useTestFile     │  │     │  │ - tabs[]    │ │- menuState│  │      │
│  │  └─────────────────┘  │     │  │ - activeTab │ │- grips    │  │      │
│  │                       │     │  └─────────────┘ └───────────┘  │      │
│  └───────────────────────┘     └─────────────────────────────────┘      │
│              │ IPC (window.api)                                          │
└──────────────┼───────────────────────────────────────────────────────────┘
               │
┌──────────────▼───────────────────────────────────────────────────────────┐
│                              Main Process                                 │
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

### 1. File Open Flow (Explorer → Editor)

```
┌──────────┐     ┌──────────────────┐     ┌─────────────────┐     ┌──────────────┐
│  User    │     │     Explorer     │     │  workspaceStore │     │  useTabBridge│
└────┬─────┘     └────────┬─────────┘     └────────┬────────┘     └──────┬───────┘
     │                    │                        │                     │
     │  Click file        │                        │                     │
     │ ──────────────────►│                        │                     │
     │                    │                        │                     │
     │                    │ setFileOpenIntent()     │                     │
     │                    │ ──────────────────────►│                     │
     │                    │                        │                     │
     │                    │                        │  subscribe()        │
     │                    │                        │ ───────────────────►│
     │                    │                        │                     │
     │                    │                        │                     │ IPC: readFile
     │                    │                        │                     │──────────────►
     │                    │                        │                     │
     │                    │                        │                     │ ◄── content
     │                    │                        │                     │
     │                    │                        │                     │ tabStore.openTab()
     │                    │                        │                     │──────────►
     │                    │                        │                     │
     │◄──────────────────── UI Update: Editor shows content ────────────────────────
```

### 2. Tab Lifecycle Flow (Preview / Pinned)

```
┌──────────────────────────────────────────────────────────────────────────┐
│                           Tab States                                      │
│                                                                          │
│   ┌─────────────┐  dblclick  ┌─────────────┐                            │
│   │   PREVIEW   │ ─────────►│   PINNED    │                            │
│   │ (temporary) │  or edit   │ (permanent) │                            │
│   │             │           │             │                            │
│   │ • Replaced  │           │ • Stays in  │                            │
│   │   by next   │           │   tab bar   │                            │
│   │   preview   │           │ • Tracks    │                            │
│   └─────────────┘           │   dirty     │                            │
│                              │   state     │                            │
│   Single-click: opens       └─────────────┘                            │
│   as preview tab                                                        │
│                                                                          │
│   Double-click or edit: pins the tab                                    │
└──────────────────────────────────────────────────────────────────────────┘
```

### 3. Save Flow

```
┌──────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│   User   │     │  EditorPane  │     │  Editor.tsx  │     │     IPC      │
└────┬─────┘     └──────┬───────┘     └──────┬───────┘     └──────┬───────┘
     │                  │                    │                    │
     │  Cmd+S           │                    │                    │
     │─────────────────►│                    │                    │
     │                  │                    │                    │
     │                  │ getMarkdown()      │                    │
     │                  │────────────────────│                    │
     │                  │                    │                    │
     │                  │ onSave(markdown)   │                    │
     │                  │───────────────────►│                    │
     │                  │                    │                    │
     │                  │                    │ writeFile()        │
     │                  │                    │───────────────────►│
     │                  │                    │                    │
     │                  │                    │ ◄─── success       │
     │                  │                    │                    │
     │                  │                    │ markSaved()        │
     │                  │                    │──────────►         │
     │                  │                    │                    │
```

### 4. Dirty Detection Flow

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│   Tiptap     │     │  EditorPane  │     │   tabStore   │     │    TabBar    │
└──────┬───────┘     └──────┬───────┘     └──────┬───────┘     └──────┬───────┘
       │                    │                    │                    │
       │  onUpdate event    │                    │                    │
       │───────────────────►│                    │                    │
       │                    │                    │                    │
       │                    │ getMarkdown()      │                    │
       │                    │────────────────────│                    │
       │                    │                    │                    │
       │                    │ updateContent()    │                    │
       │                    │───────────────────►│                    │
       │                    │                    │                    │
       │                    │                    │ content !==        │
       │                    │                    │ savedContent?      │
       │                    │                    │───────────────────►│
       │                    │                    │                    │
       │                    │                    │    ┌───────────────┴───────┐
       │                    │                    │    │ Show dirty indicator  │
       │                    │                    │    │ (dot on tab)          │
       │                    │                    │    └───────────────────────┘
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
│  activeTabId: string | null     │         content, isPreview)           │
│                                 │  closeTab(id)                         │
│                                 │  setActiveTab(id)                     │
│                                 │  pinTab(id)                           │
│                                 │  updateContent(id, content)           │
│                                 │  markSaved(id, content)               │
│                                 │  renameTab(oldId, newId, newName)     │
│                                 │  reorderTabs(from, to)                │
│                                 │  closeAllTabs()                       │
├─────────────────────────────────┴───────────────────────────────────────┤
│  TabItem = {                                                             │
│    id: string,             // absolute file path (unique ID)            │
│    name: string,           // file name with extension                  │
│    parentName: string,     // parent folder name (disambiguation)       │
│    content: string,        // current editor content (markdown)         │
│    savedContent: string,   // content at last save (dirty detection)    │
│    isPreview: boolean,     // preview tab (replaced by next preview)    │
│  }                                                                       │
├─────────────────────────────────────────────────────────────────────────┤
│  Selector Hooks (optimized re-renders)                                   │
│  ──────────────────────────────────────                                  │
│  useTabs(), useActiveTabId(), useActiveTab(), useDuplicateNames()       │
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
│  menuType: 'row' | 'column'    │  closeMenu()                          │
│  menuPosition: { x, y }        │  showGrips(tablePos, row, col)        │
│  menuTargetIndex: number        │  hideGrips()                          │
│  activeTablePos: number | null  │  setHoveredRow(index)                 │
│  gripsVisible: boolean          │  setHoveredColumn(index)              │
│  gripsTablePos: number | null   │  reset()                              │
│  hoveredRowIndex: number | null │                                       │
│  hoveredColumnIndex: number     │                                       │
├─────────────────────────────────┴───────────────────────────────────────┤
│  Note: Manages table UI state (grip handles, context menu, hover).      │
│  Grips are shown on double-click; context menu on grip click.           │
└─────────────────────────────────────────────────────────────────────────┘
```

### Data Transformation

```
JSON Document (Tiptap)                    Markdown File (.md)
┌─────────────────────────┐              ┌─────────────────────────────┐
│ { type: 'doc',          │              │ # Heading 1                 │
│   content: [            │              │                             │
│     { type: 'heading',  │   serialize  │ Some **bold** text.         │
│       attrs: {level: 1},│ ───────────► │                             │
│       content: [...] }, │              │ | Col 1 | Col 2 |           │
│     { type: 'paragraph',│              │ |-------|-------|           │
│       content: [...] }, │              │ | data  | data  |           │
│     { type: 'table',    │              │                             │
│       content: [...] }  │   parse      │ ```python                   │
│   ]                     │ ◄─────────── │ print("hello")              │
│ }                       │              │ ```                         │
└─────────────────────────┘              └─────────────────────────────┘
         ▲                                           │
         │                                           │
    EditorPane                                  File System
    (in memory)                               (on disk)
```

---

## Component Hierarchy

```
Editor.tsx (Orchestrator)
├── TabBar.tsx                     # Tab strip with drag-drop reordering
│   ├── Tab.tsx                    # Individual tab (preview, pinned, dirty states)
│   └── NewNoteMenu.tsx            # Dropdown to create or open files
├── TitleBar.tsx                   # Editable file name in editor header
├── Breadcrumb.tsx                 # File path display
├── FilePicker.tsx                 # Modal for opening existing files
└── EditorPane.tsx                 # Tiptap editor wrapper
    ├── BubbleToolbar.tsx          # Floating toolbar on text selection
    │   ├── Bold / Italic / Strikethrough / Code buttons
    │   ├── Link button → LinkInput.tsx (URL input)
    │   └── Heading selectors (H1-H3)
    ├── LinkHoverMenu.tsx          # Hover popup on links (URL + edit/unlink)
    ├── TableOverlay.tsx           # Table controls container
    │   ├── RowGrip.tsx            # Row handle (left side)
    │   ├── ColumnGrip.tsx         # Column handle (top side)
    │   ├── TableAddButtons.tsx    # Add row/column at edges
    │   └── TableContextMenu.tsx   # Right-click menu (add/delete row/column)
    └── SlashMenu.tsx              # Command palette (via SlashCommand extension)
        └── SlashMenuItem.tsx      # Individual command (icon, title, description)
```

---

## File Reference

| File | Purpose |
|------|---------|
| `Editor.tsx` | Main orchestrator, tab bridge, save/rename handlers |
| `components/TabBar.tsx` | Tab strip, drag-drop reordering, sidebar toggle |
| `components/Tab.tsx` | Individual tab (preview badge, dirty indicator) |
| `components/TitleBar.tsx` | Editable file name in editor header |
| `components/Breadcrumb.tsx` | File path breadcrumb display |
| `components/NewNoteMenu.tsx` | Dropdown menu to create or open files |
| `components/FilePicker.tsx` | Modal for opening existing files |
| `components/EditorPane.tsx` | Tiptap initialization, content rendering |
| `components/bubble-toolbar/BubbleToolbar.tsx` | Floating toolbar on selection |
| `components/bubble-toolbar/LinkInput.tsx` | URL input for link insertion |
| `components/link-hover-menu/LinkHoverMenu.tsx` | Link hover popup (edit/unlink) |
| `components/slash-menu/SlashMenu.tsx` | Command palette menu |
| `components/slash-menu/SlashMenuItem.tsx` | Individual command item |
| `components/table/TableOverlay.tsx` | Table controls container |
| `components/table/RowGrip.tsx` | Row resize/action handle |
| `components/table/ColumnGrip.tsx` | Column resize/action handle |
| `components/table/TableAddButtons.tsx` | Add row/column buttons |
| `components/table/TableContextMenu.tsx` | Table context menu |
| `hooks/useTabBridge.ts` | Explorer fileOpenIntent → tab system bridge |
| `hooks/useTestFile.ts` | Development helper for test markdown file |
| `stores/tabStore.ts` | Zustand - tab state, preview/pinned lifecycle |
| `stores/tableStore.ts` | Zustand - table UI state (grips, menu, hover) |
| `extensions/index.ts` | Extension registry (getEditorExtensions) |
| `extensions/taskListInputRule.ts` | Custom input rule for task lists |
| `extensions/slash-command/slashCommand.ts` | Slash command Tiptap extension |
| `extensions/slash-command/slashCommandItems.ts` | Command definitions |
| `extensions/table/MaekTable.ts` | Custom table extension |
| `extensions/table/tableCommands.ts` | Table action commands |
| `utils/displayName.ts` | File name formatting utilities |
| `utils/fileIcons.ts` | File type icon mapping |
| `styles/editor.css` | Editor CSS (tables, code blocks, menus, links) |
| `types.ts` | TypeScript interfaces (TabItem, TableInfo, etc.) |

---

## IPC Channels

| Channel | Direction | Purpose |
|---------|-----------|---------|
| `fs:file:read` | R→M | Read file content (returns string) |
| `fs:file:write` | R→M | Write file content |
| `fs:file:move` | R→M | Rename file (move to same dir with new name) |

> R→M: Renderer to Main

---

## Tiptap Extensions

| Extension | Package | Configuration |
|-----------|---------|---------------|
| StarterKit | `@tiptap/starter-kit` | `heading: { levels: [1, 2, 3] }`, `codeBlock: false`, `dropcursor: false` |
| Placeholder | `@tiptap/extension-placeholder` | `"Type '/' for commands..."` |
| Markdown | `tiptap-markdown` | `html: false`, `transformPastedText: true` |
| TaskList | `@tiptap/extension-task-list` | - |
| TaskItem | `@tiptap/extension-task-item` | `nested: true` |
| TaskListShortcut | Custom (`taskListInputRule.ts`) | Input rule for task list creation |
| MaekTable | Custom (`table/MaekTable.ts`) | No manual column resize |
| TableRow | `@tiptap/extension-table-row` | - |
| TableHeader | `@tiptap/extension-table-header` | - |
| TableCell | `@tiptap/extension-table-cell` | - |
| CodeBlockLowlight | `@tiptap/extension-code-block-lowlight` | `lowlight` with common languages, default: `plaintext` |
| Link | `@tiptap/extension-link` | `openOnClick: false`, `autolink: true`, `linkOnPaste: true` |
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
| Divider | Horizontal rule | --- | divider, hr, horizontal, rule, line |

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
| `@tiptap/extension-code-block-lowlight` | Syntax highlighted code blocks |
| `@tiptap/extension-placeholder` | Empty editor placeholder |
| `@tiptap/extension-task-list` | Task list (checklist) support |
| `@tiptap/extension-task-item` | Task list item node |
| `@tiptap/extension-link` | Link handling |
| `lowlight` | Syntax highlighting engine |
| `tiptap-markdown` | Markdown import/export |
| `zustand` | State management (already installed) |

---

## Related Files (Outside Feature)

| File | Purpose |
|------|---------|
| `FE/src/main/index.ts` | IPC handlers for file operations |
| `FE/src/preload/index.ts` | IPC bridge (readFile, writeFile, moveFile) |
| `FE/src/shared/types.ts` | ReadFileResult, WriteFileResult, MoveFileResult types |
| `FE/src/shared/constants.ts` | FILE_READ, FILE_WRITE, FILE_MOVE channels |
| `FE/src/renderer/features/explorer/stores/workspaceStore.ts` | fileOpenIntent subscription |
| `FE/src/renderer/layouts/MainLayout.tsx` | Editor panel container |
