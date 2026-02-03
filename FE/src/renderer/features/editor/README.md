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
│  │  │ TabBar                                                       ││    │
│  │  │  ┌─────┐ ┌─────┐ ┌─────┐                                    ││    │
│  │  │  │ Tab │ │ Tab │ │ Tab │  (max 3 alive)                     ││    │
│  │  │  └─────┘ └─────┘ └─────┘                                    ││    │
│  │  └─────────────────────────────────────────────────────────────┘│    │
│  │  ┌─────────────────────────────────────────────────────────────┐│    │
│  │  │ EditorPane (Tiptap)                                         ││    │
│  │  │  ┌──────────────┐ ┌────────────────────────────────────────┐││    │
│  │  │  │BubbleToolbar │ │ Content Area                           │││    │
│  │  │  │ (floating)   │ │  - Headings (H1-H3)                    │││    │
│  │  │  └──────────────┘ │  - Tables (resizable)                  │││    │
│  │  │                   │  - Code Blocks (syntax highlight)      │││    │
│  │  │                   └────────────────────────────────────────┘││    │
│  │  └─────────────────────────────────────────────────────────────┘│    │
│  └─────────────────────────────────────────────────────────────────┘    │
│                                                                          │
│  ┌───────────────────────┐     ┌─────────────────────────────────┐      │
│  │        Hooks          │     │           Stores (Zustand)       │      │
│  │  ┌─────────────────┐  │     │  ┌─────────────┐ ┌───────────┐  │      │
│  │  │useEditorInstance│  │◄───►│  │  tabStore   │ │editorStore│  │      │
│  │  │useTabManager    │  │     │  │ - tabs[]    │ │- editors  │  │      │
│  │  │useFileOperations│  │     │  │ - activeTab │ │- hashes   │  │      │
│  │  │useDirtyDetection│  │     │  └─────────────┘ └───────────┘  │      │
│  │  └─────────────────┘  │     └─────────────────────────────────┘      │
│  └───────────────────────┘                                               │
│              │ IPC (window.api)                                          │
└──────────────┼───────────────────────────────────────────────────────────┘
               │
┌──────────────▼───────────────────────────────────────────────────────────┐
│                              Main Process                                 │
│  ┌─────────────────┐  ┌─────────────────┐                                │
│  │  IPC Handlers   │  │  fs/promises    │                                │
│  │  - fs:file:read │  │  - readFile     │                                │
│  │  - fs:file:write│  │  - writeFile    │                                │
│  └─────────────────┘  └─────────────────┘                                │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## Data Flow Diagrams

### 1. File Open Flow (Explorer → Editor)

```
┌──────────┐     ┌──────────────────┐     ┌─────────────────┐     ┌──────────────┐
│  User    │     │     Explorer     │     │  workspaceStore │     │   tabStore   │
└────┬─────┘     └────────┬─────────┘     └────────┬────────┘     └──────┬───────┘
     │                    │                        │                     │
     │  Click file        │                        │                     │
     │ ──────────────────►│                        │                     │
     │                    │                        │                     │
     │                    │  setSelectedFile()     │                     │
     │                    │ ──────────────────────►│                     │
     │                    │                        │                     │
     │                    │                        │  subscribe()        │
     │                    │                        │ ───────────────────►│
     │                    │                        │                     │
     │                    │                        │                     │ openTab()
     │                    │                        │                     │──────────►
     │                    │                        │                     │
     │                    │                        │                     │  IPC: readFile
     │                    │                        │                     │──────────────►
     │                    │                        │                     │
     │                    │                        │                     │ ◄── content
     │                    │                        │                     │
     │◄──────────────────── UI Update: Editor shows content ────────────────────────
```

### 2. Tab Lifecycle Flow (Memory Management)

```
┌──────────────────────────────────────────────────────────────────────────┐
│                           Tab States                                      │
│                                                                          │
│   ┌─────────────┐         ┌─────────────┐         ┌─────────────┐       │
│   │   ALIVE     │ prune   │   ZOMBIE    │ activate│   ALIVE     │       │
│   │ (3 max)     │────────►│ (destroyed) │────────►│ (restored)  │       │
│   │             │         │             │         │             │       │
│   │ • Editor    │         │ • No editor │         │ • New editor│       │
│   │   instance  │         │ • Serialized│         │ • Restored  │       │
│   │ • In memory │         │   content   │         │   content   │       │
│   └─────────────┘         │ • Cursor pos│         │ • Cursor pos│       │
│                           └─────────────┘         └─────────────┘       │
│                                                                          │
│   LRU Algorithm: Keep active + 2 most recent tabs alive                 │
└──────────────────────────────────────────────────────────────────────────┘
```

### 3. Save Flow

```
┌──────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│   User   │     │  EditorPane  │     │   tabStore   │     │     IPC      │
└────┬─────┘     └──────┬───────┘     └──────┬───────┘     └──────┬───────┘
     │                  │                    │                    │
     │  Cmd+S           │                    │                    │
     │─────────────────►│                    │                    │
     │                  │                    │                    │
     │                  │ editor.getJSON()   │                    │
     │                  │────────────────────│                    │
     │                  │                    │                    │
     │                  │ toMarkdown()       │                    │
     │                  │────────────────────│                    │
     │                  │                    │                    │
     │                  │ writeFile()        │                    │
     │                  │───────────────────────────────────────►│
     │                  │                    │                    │
     │                  │                    │ ◄─── success       │
     │                  │                    │                    │
     │                  │ setDirty(false)    │                    │
     │                  │───────────────────►│                    │
     │                  │                    │                    │
     │◄─── Toast: "Saved" ───────────────────│                    │
```

### 4. Dirty Detection Flow

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│   Tiptap     │     │useDirtyDetect│     │   tabStore   │     │    TabBar    │
└──────┬───────┘     └──────┬───────┘     └──────┬───────┘     └──────┬───────┘
       │                    │                    │                    │
       │  onUpdate event    │                    │                    │
       │───────────────────►│                    │                    │
       │                    │                    │                    │
       │                    │ computeHash()      │                    │
       │                    │────────────────────│                    │
       │                    │                    │                    │
       │                    │ hash !== original? │                    │
       │                    │────────────────────│                    │
       │                    │                    │                    │
       │                    │ setDirty(true)     │                    │
       │                    │───────────────────►│                    │
       │                    │                    │                    │
       │                    │                    │  isDirty changed   │
       │                    │                    │───────────────────►│
       │                    │                    │                    │
       │                    │                    │    ┌───────────────┴───────┐
       │                    │                    │    │ Show dirty indicator  │
       │                    │                    │    │ (red dot on tab)      │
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
│  tabs: TabMetadata[]            │  openTab(path, name)                  │
│  activeTabId: string | null     │  closeTab(tabId)                      │
│  tabOrder: string[]             │  activateTab(tabId)                   │
│  maxAliveTabs: number (3)       │  setDirty(tabId, bool)                │
│                                 │  updateCursor(tabId, pos)             │
│                                 │  updateScroll(tabId, scrollY)         │
│                                 │  saveSerializedContent(tabId, json)   │
│                                 │  reorderTabs(from, to)                │
│                                 │  transitionToZombie(tabId)            │
│                                 │  transitionToAlive(tabId)             │
├─────────────────────────────────┴───────────────────────────────────────┤
│  TabMetadata = {                                                         │
│    id: string,             // file path as unique ID                    │
│    filePath: string,       // absolute file path                        │
│    fileName: string,       // display name                              │
│    state: 'alive' | 'zombie',                                           │
│    isDirty: boolean,       // unsaved changes indicator                 │
│    cursorPosition?: { line: number, column: number },                   │
│    scrollPosition?: number,                                             │
│    serializedContent?: string,  // JSON string for zombie restoration   │
│    lastAccessed: number         // timestamp for LRU                    │
│  }                                                                       │
├─────────────────────────────────────────────────────────────────────────┤
│  Selector Hooks (optimized re-renders)                                   │
│  ──────────────────────────────────────                                  │
│  useTabs(), useActiveTabId(), useActiveTab(),                           │
│  useAliveTabs(), useTabDirty(tabId)                                     │
└─────────────────────────────────────────────────────────────────────────┘
```

### editorStore (Zustand)

```
┌─────────────────────────────────────────────────────────────────────────┐
│                             editorStore                                  │
├─────────────────────────────────────────────────────────────────────────┤
│  State                          │  Actions                              │
│  ─────                          │  ───────                              │
│  editors: Map<tabId, Editor>    │  registerEditor(tabId, editor)        │
│  contentHashes: Map<tabId, str> │  unregisterEditor(tabId)              │
│                                 │  getEditor(tabId): Editor | undefined │
│                                 │  setContentHash(tabId, hash)          │
│                                 │  getContentHash(tabId): string        │
├─────────────────────────────────┴───────────────────────────────────────┤
│  Note: Editor instances are registered here for:                         │
│  1. AI context extraction (getting current document content)            │
│  2. Cross-component editor access                                        │
│  3. Programmatic editor commands                                         │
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
├── TabBar.tsx                 # Tab strip with add/close controls
│   └── Tab.tsx                # Individual tab (active, dirty, zombie states)
└── EditorPane.tsx             # Tiptap editor wrapper
    ├── BubbleToolbar.tsx      # Floating toolbar on text selection
    │   ├── Bold / Italic buttons
    │   ├── Heading selectors (H1-H3)
    │   └── Table insert button
    ├── TableContextMenu.tsx   # Right-click menu for tables
    │   ├── Add row above/below
    │   ├── Add column left/right
    │   ├── Delete row/column
    │   └── Delete table
    └── CodeBlockWrapper.tsx   # Enhanced code block
        ├── Language selector dropdown
        ├── Copy button
        └── Syntax highlighted content
```

---

## File Reference

| File | Purpose |
|------|---------|
| `Editor.tsx` | Main orchestrator, workspace integration, layout |
| `TabBar.tsx` | Tab strip, reordering, add/close controls |
| `Tab.tsx` | Individual tab renderer, dirty/active states |
| `EditorPane.tsx` | Tiptap initialization, content rendering |
| `BubbleToolbar.tsx` | Floating menu on selection |
| `TableContextMenu.tsx` | Table row/column operations |
| `CodeBlockWrapper.tsx` | Code block with language picker |
| `useEditorInstance.ts` | Tiptap editor hook with extensions |
| `useTabManager.ts` | Tab lifecycle (alive/zombie) orchestration |
| `useDirtyDetection.ts` | Change tracking via content hash |
| `useFileOperations.ts` | IPC wrapper for file read/write |
| `useMarkdownSync.ts` | JSON ↔ Markdown serialization |
| `tabStore.ts` | Zustand - tab metadata, dirty states |
| `editorStore.ts` | Zustand - editor instance registry |
| `contentHash.ts` | Hash computation for dirty detection |

---

## IPC Channels

| Channel | Direction | Purpose |
|---------|-----------|---------|
| `fs:file:read` | R→M | Read file content (returns string) |
| `fs:file:write` | R→M | Write file content |
| `fs:file:create` | R→M | Create new file in directory |

> R→M: Renderer to Main

---

## Tiptap Extensions

| Extension | Package | Configuration |
|-----------|---------|---------------|
| StarterKit | `@tiptap/starter-kit` | `heading: { levels: [1, 2, 3] }`, `codeBlock: false` |
| Table | `@tiptap/extension-table` | `resizable: true` |
| TableRow | `@tiptap/extension-table-row` | - |
| TableHeader | `@tiptap/extension-table-header` | - |
| TableCell | `@tiptap/extension-table-cell` | - |
| CodeBlockLowlight | `@tiptap/extension-code-block-lowlight` | `lowlight` with common languages |
| BubbleMenu | `@tiptap/extension-bubble-menu` | Show on selection |
| Placeholder | `@tiptap/extension-placeholder` | `"Start writing..."` |
| Markdown | `tiptap-markdown` | `html: false`, `tightLists: true` |

---

## Dependencies

| Package | Purpose |
|---------|---------|
| `@tiptap/react` | React bindings for Tiptap |
| `@tiptap/pm` | ProseMirror core (peer dependency) |
| `@tiptap/starter-kit` | Essential nodes and marks |
| `@tiptap/extension-table` | Table node support |
| `@tiptap/extension-table-row` | Table row node |
| `@tiptap/extension-table-header` | Table header cell |
| `@tiptap/extension-table-cell` | Table cell node |
| `@tiptap/extension-code-block-lowlight` | Syntax highlighted code blocks |
| `@tiptap/extension-bubble-menu` | Floating selection menu |
| `@tiptap/extension-placeholder` | Empty editor placeholder |
| `lowlight` | Syntax highlighting engine |
| `tiptap-markdown` | Markdown import/export |
| `zustand` | State management (already installed) |

---

## Related Files (Outside Feature)

| File | Purpose |
|------|---------|
| `FE/src/main/index.ts` | IPC handlers for file operations |
| `FE/src/preload/index.ts` | IPC bridge (readFile, writeFile) |
| `FE/src/shared/types.ts` | ReadFileResult, WriteFileResult types |
| `FE/src/shared/constants.ts` | FILE_READ, FILE_WRITE channels |
| `FE/src/renderer/features/explorer/stores/workspaceStore.ts` | selectedFile subscription |
| `FE/src/renderer/layouts/MainLayout.tsx` | Editor panel container |

---

## Memory Optimization Strategy

### Tab Lifecycle Rules

1. **Maximum 3 Alive Tabs**: Only 3 Tiptap editor instances exist in memory at any time
2. **LRU Eviction**: When opening a 4th tab, the least recently used (non-active) tab becomes zombie
3. **Zombie State**: `editor.destroy()` called, only metadata and serialized content kept
4. **Resurrection**: When zombie tab activated, new editor created with serialized content
5. **Position Restoration**: Cursor position and scroll offset restored on resurrection

### Memory Impact

| State | Memory Usage | Description |
|-------|--------------|-------------|
| Alive | ~2-5 MB | Full ProseMirror/Tiptap instance |
| Zombie | ~10-50 KB | JSON string + metadata only |

### Implementation Notes

```typescript
// Zombie transition: save state before destroy
const content = editor.getJSON()
tabStore.saveSerializedContent(tabId, JSON.stringify(content))
tabStore.updateCursor(tabId, editor.state.selection.anchor)
editor.destroy()
tabStore.transitionToZombie(tabId)

// Resurrection: create new editor with saved state
const content = JSON.parse(tabStore.getSerializedContent(tabId))
const newEditor = new Editor({ content, extensions: [...] })
editorStore.registerEditor(tabId, newEditor)
tabStore.transitionToAlive(tabId)
```
