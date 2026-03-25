# Chat Feature

> AI chat panel with message streaming, model selection, and session history

---

## System Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│                              Renderer Process                             │
│  ┌─────────────────────────────────────────────────────────────────┐    │
│  │  ChatPanel.tsx (Orchestrator)                                    │    │
│  │  ┌─────────────────────────────────────────────────────────────┐│    │
│  │  │ Header                                                      ││    │
│  │  │  ┌────────────────┐  ┌──────────────────┐  ┌────────────┐  ││    │
│  │  │  │HistoryTrigger  │  │  NewChatButton   │  │PanelToggle │  ││    │
│  │  │  │ (title + v)    │  │  (+ icon)        │  │  (« icon)  │  ││    │
│  │  │  └────────────────┘  └──────────────────┘  └────────────┘  ││    │
│  │  └─────────────────────────────────────────────────────────────┘│    │
│  │  ┌─────────────────────────────────────────────────────────────┐│    │
│  │  │ MessageList (overflow-y-auto, flex-col)                     ││    │
│  │  │  ┌───────────────────────────────────────────────────────┐  ││    │
│  │  │  │ UserBubble (right-aligned, background bubble)         │  ││    │
│  │  │  └───────────────────────────────────────────────────────┘  ││    │
│  │  │  ┌───────────────────────────────────────────────────────┐  ││    │
│  │  │  │ AIBubble (left-aligned, markdown rendering)           │  ││    │
│  │  │  │  ├── Thinking state (cursor blink / streaming)        │  ││    │
│  │  │  │  └── CodeBlock                                        │  ││    │
│  │  │  │      ├── Header (language: ts, python ...)            │  ││    │
│  │  │  │      └── Actions: [Apply] [Copy] [Insert]             │  ││    │
│  │  │  └───────────────────────────────────────────────────────┘  ││    │
│  │  └─────────────────────────────────────────────────────────────┘│    │
│  │  ┌─────────────────────────────────────────────────────────────┐│    │
│  │  │ InputDeck (border, rounded-md)                              ││    │
│  │  │  ┌───────────────────────────────────────────────────────┐  ││    │
│  │  │  │ AutoResizeTextarea (min-h ~ max-h)                    │  ││    │
│  │  │  │  + mention highlight backdrop                          │  ││    │
│  │  │  └───────────────────────────────────────────────────────┘  ││    │
│  │  │  ┌───────────────────────────────────────────────────────┐  ││    │
│  │  │  │ FileContextChips (attached file/snippet badges)       │  ││    │
│  │  │  └───────────────────────────────────────────────────────┘  ││    │
│  │  │  ┌───────────────────────────────────────────────────────┐  ││    │
│  │  │  │ ImagePreviewChips (image thumbnails, removable)       │  ││    │
│  │  │  └───────────────────────────────────────────────────────┘  ││    │
│  │  │  ┌───────────────────────────────────────────────────────┐  ││    │
│  │  │  │ UtilityToolbar                                        │  ││    │
│  │  │  │  [📷 Image] [@ Mention*] [Model v] [Send]             │  ││    │
│  │  │  │  * double-click toggles active-file auto include      │  ││    │
│  │  │  └───────────────────────────────────────────────────────┘  ││    │
│  │  └─────────────────────────────────────────────────────────────┘│    │
│  └─────────────────────────────────────────────────────────────────┘    │
│                                                                          │
│  ┌───────────────────────┐     ┌─────────────────────────────────┐      │
│  │         Hooks         │     │         Stores (Zustand)         │      │
│  │  ┌─────────────────┐  │     │  ┌─────────────┐ ┌───────────┐  │      │
│  │  │ useChat         │  │<--->│  │ chatStore   │ │sessionStr │  │      │
│  │  │ useAutoResize   │  │     │  │ - messages  │ │- sessions │  │      │
│  │  │ useMentionAuto  │  │     │  │ - streaming │ │- activeId │  │      │
│  │  │ useCodeInsert   │  │     │  │ - model     │ │- title    │  │      │
│  │  │ useScrollBottom │  │     │  ├─────────────┤ └───────────┘  │      │
│  │  └─────────────────┘  │     │  │fileCtxStore │ ┌───────────┐  │      │
│  │                        │     │  │- attachments│ │imgAttStore│  │      │
│  │                        │     │  │- pending    │ │- images   │  │      │
│  │                        │     │  └─────────────┘ └───────────┘  │      │
│  └───────────────────────┘     └─────────────────────────────────┘      │
│              │ API (fetch / SSE)                                          │
└──────────────┼───────────────────────────────────────────────────────────┘
               │
┌──────────────▼───────────────────────────────────────────────────────────┐
│                           LLM Providers (Direct)                          │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────────────┐   │
│  │  Anthropic API  │  │  OpenAI API     │  │  Google API             │   │
│  │  (SSE stream)   │  │  (SSE stream)   │  │  (SSE stream)           │   │
│  └─────────────────┘  └─────────────────┘  └─────────────────────────┘   │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## Data Flow Diagrams

### 1. Message Send and Streaming Response Flow

```
┌──────────┐     ┌──────────────────┐     ┌─────────────────┐     ┌──────────────┐
│   User   │     │  InputDeck       │     │   chatStore     │     │  LLM API     │
└────┬─────┘     └────────┬─────────┘     └────────┬────────┘     └──────┬───────┘
     │                    │                        │                     │
     │  Enter / Send      │                        │                     │
     │  click             │                        │                     │
     │ ──────────────────>│                        │                     │
     │                    │                        │                     │
     │                    │ addMessage(user)       │                     │
     │                    │ ──────────────────────>│                     │
     │                    │                        │                     │
     │                    │ setStreaming(true)     │                     │
     │                    │ ──────────────────────>│                     │
     │                    │                        │                     │
     │                    │                        │  POST (stream)      │
     │                    │                        │ ───────────────────>│
     │                    │                        │                     │
     │                    │                        │  SSE: token chunks  │
     │                    │                        │ <────────────────── │
     │                    │                        │                     │
     │                    │                        │ appendToken()       │
     │                    │                        │ (repeat per chunk)  │
     │                    │                        │──────────>          │
     │                    │                        │                     │
     │                    │                        │  SSE: [DONE]        │
     │                    │                        │ <────────────────── │
     │                    │                        │                     │
     │                    │ setStreaming(false)    │                     │
     │                    │ ──────────────────────>│                     │
     │                    │                        │                     │
     │<──────────────────── UI Update: AIBubble rendering complete ──────────────
```

### 2. Stop Stream Flow (For LLM Integration)

```
┌──────────┐     ┌──────────────────┐     ┌─────────────────┐
│   User   │     │  InputDeck       │     │   chatStore     │
└────┬─────┘     └────────┬─────────┘     └────────┬────────┘
     │                    │                        │
     │  Click Stop button │                        │
     │ ──────────────────>│                        │
     │                    │                        │
     │                    │ setStreaming(false)    │
     │                    │ ──────────────────────>│
     │                    │                        │
     │<─── UI: Stop -> Send button toggle ─────────

Note: Stop cancels the active stream via AbortController in the main process.
```

### 3. Model Change Flow

```
┌──────────┐     ┌──────────────────┐     ┌─────────────────┐     ┌──────────────┐
│   User   │     │UtilityToolbar    │     │   chatStore     │     │  ModelMenu   │
└────┬─────┘     └────────┬─────────┘     └────────┬────────┘     └──────┬───────┘
     │                    │                        │                     │
     │  Click trigger     │                        │                     │
     │  (Model v)         │                        │                     │
     │ ──────────────────>│                        │                     │
     │                    │                        │                     │
     │                    │ Open ModelMenu         │                     │
     │                    │────────────────────────────────────────────>│
     │                    │                        │                     │
     │  Select model      │                        │                     │
     │ ─────────────────────────────────────────────────────────────────>│
     │                    │                        │                     │
     │                    │ setModel(modelId)      │                     │
     │                    │ ──────────────────────>│                     │
     │                    │                        │                     │
     │<──── UtilityToolbar model name text update ────────────────────────
```

### 4. Session History Navigation Flow

```
┌──────────┐     ┌──────────────────┐     ┌─────────────────┐     ┌──────────────┐
│   User   │     │ HistoryTrigger   │     │  sessionStore   │     │  chatStore   │
└────┬─────┘     └────────┬─────────┘     └────────┬────────┘     └──────┬───────┘
     │                    │                        │                     │
     │  Click trigger     │                        │                     │
     │ ──────────────────>│                        │                     │
     │                    │                        │                     │
     │                    │ Open HistoryPopover    │                     │
     │                    │────────────>           │                     │
     │                    │                        │                     │
     │  Select session    │                        │                     │
     │ ──────────────────>│                        │                     │
     │                    │                        │                     │
     │                    │ setActiveSession(id)   │                     │
     │                    │ ──────────────────────>│                     │
     │                    │                        │                     │
     │                    │                        │ loadMessages(id)    │
     │                    │                        │ ───────────────────>│
     │                    │                        │                     │
     │                    │                        │ setMessages(msgs)   │
     │                    │                        │ <────────────────── │
     │                    │                        │                     │
     │<──── UI Update: MessageList + Header title update ────────────────
```

### 5. File Context Attachment Flow (@mention / Cmd+L)

```
┌──────────┐     ┌──────────────────┐     ┌──────────────────┐     ┌──────────────┐
│   User   │     │ InputDeck /      │     │ fileContextStore │     │  chatHandler │
│          │     │ BubbleToolbar    │     │                  │     │  (main)      │
└────┬─────┘     └────────┬─────────┘     └────────┬─────────┘     └──────┬───────┘
     │                    │                        │                      │
     │  @mention or ⌘L   │                        │                      │
     │ ──────────────────>│                        │                      │
     │                    │                        │                      │
     │                    │ addFileAttachment() or │                      │
     │                    │ addSnippetAttachment() │                      │
     │                    │ ──────────────────────>│                      │
     │                    │                        │                      │
     │                    │ UI: FileContextChips   │                      │
     │                    │<──────────────────────── show attached files  │
     │                    │                        │                      │
     │  Send message      │                        │                      │
     │ ──────────────────>│                        │                      │
     │                    │                        │                      │
     │                    │ useChat: collect        │                      │
     │                    │ attachments + clear     │                      │
     │                    │ ──────────────────────>│                      │
     │                    │                        │                      │
     │                    │ IPC: chatSend(content, fileContexts)          │
     │                    │ ─────────────────────────────────────────────>│
     │                    │                        │                      │
     │                    │                        │  buildUserContent()  │
     │                    │                        │  (XML-wrap contexts) │
     │                    │                        │  ──────────>         │
```

Attachment sources:
- **@mention**: Type `@` in textarea -> MentionPopover -> markdown files attach, non-markdown shows toast and is blocked
- **Cmd+L (keyboard)**: Select text in EditorPane -> ⌘L -> adds snippet attachment
- **BubbleToolbar**: Select text -> click "Add to Chat" button -> adds snippet attachment

Mention attachment guardrails:
- Renderer guard: blocks non-markdown selection and shows a toast (`Only Markdown files can be attached right now.`)
- Main process guard: `chatReadAttachment` re-validates extension, size limit (500KB), and binary content before returning text
- Persistence split: user-visible text is stored in `content`, while structured file/snippet contexts are stored in `contexts_json`

### 6. Image Attachment Flow (Button / Paste / Drag-Drop)

```
┌──────────┐     ┌──────────────────┐     ┌───────────────────┐     ┌──────────────┐
│   User   │     │ InputDeck        │     │ imageAttachStore  │     │  chatHandler │
└────┬─────┘     └────────┬─────────┘     └────────┬──────────┘     └──────┬───────┘
     │                    │                        │                       │
     │ (A) Click 📷       │                        │                       │
     │ ──────────────────>│                        │                       │
     │                    │ IPC: openImageDialog   │                       │
     │                    │ ──────────> (Main)     │                       │
     │                    │ <── data URLs ─────────│                       │
     │                    │ addImages(items)       │                       │
     │                    │ ──────────────────────>│                       │
     │                    │                        │                       │
     │ (B) Cmd+V (image)  │                        │                       │
     │ ──────────────────>│                        │                       │
     │                    │ FileReader → dataUrl   │                       │
     │                    │ addImage(url,mime,name) │                       │
     │                    │ ──────────────────────>│                       │
     │                    │                        │                       │
     │ (C) Drag & Drop    │                        │                       │
     │ ──────────────────>│                        │                       │
     │                    │ FileReader → dataUrl   │                       │
     │                    │ addImage(url,mime,name) │                       │
     │                    │ ──────────────────────>│                       │
     │                    │                        │                       │
     │                    │ UI: ImagePreviewChips  │                       │
     │                    │<──────────────────────── show thumbnails       │
     │                    │                        │                       │
     │ Send message       │                        │                       │
     │ ──────────────────>│                        │                       │
     │                    │ IPC: chatSend(content, images)                 │
     │                    │ ──────────────────────────────────────────────>│
     │                    │                        │                       │
     │                    │                        │  Build multipart msg  │
     │                    │                        │  (last user msg only) │
     │                    │                        │  ──────────>          │
```

Image input methods:
- **Button click**: ImagePlus icon → native file dialog (`chat:openImageDialog`) → multi-select images
- **Clipboard paste (Cmd+V)**: Detects image items in `clipboardData`, reads as data URL via FileReader
- **Drag & drop**: Detects image files in drop event, visual feedback (dashed border), reads as data URL

Validation (in `imageAttachmentStore`):
- **Format**: png, jpg, jpeg, gif, webp only
- **Size**: ≤ 5MB per image
- **Count**: ≤ 10 images per message
- Errors displayed via toast notifications

Multipart message construction (in `chatHandler.ts`):
- Only the **last user message** in history gets multipart content (`text` + `image` parts)
- All other history messages remain plain text strings
- Images are sent as data URLs; the AI SDK parses them internally
- Text-only DB storage — images are not persisted

### 7. Code Block Insert and Apply Flow (Chat -> Editor / File System)

```
┌──────────┐     ┌──────────────────┐     ┌─────────────────┐     ┌──────────────┐
│   User   │     │   CodeBlock      │     │  useCodeInsert  │     │ Editor/File  │
└────┬─────┘     └────────┬─────────┘     └────────┬────────┘     └──────┬───────┘
     │                    │                        │                     │
     │  Click [Insert]    │                        │                     │
     │ ──────────────────>│                        │                     │
     │                    │ insertToEditor(code)   │                     │
     │                    │ ──────────────────────>│                     │
     │                    │                        │ runtime insertText() │
     │                    │                        │ if active editor     │
     │                    │                        │─────────────────────>│
     │                    │                        │ else clipboard write │
     │                    │                        │                     │
     │  Click [Apply]     │                        │                     │
     │ ──────────────────>│ show DiffPreview       │                     │
     │                    │─────────────────────────────────────────────>│
     │                    │                        │ readFile() + diff    │
     │                    │                        │ + writeFile()        │
     │                    │                        │ + reload open tab    │
     │<──── editor insertion or file apply confirmed ─────────────────────
```

---

## State Management

### chatStore (Zustand)

```
┌─────────────────────────────────────────────────────────────────────────┐
│                              chatStore                                   │
├─────────────────────────────────────────────────────────────────────────┤
│  State                          │  Actions                              │
│  ─────                          │  ───────                              │
│  messages: ChatMessage[]        │  addMessage(role, content, attach?,   │
│                                 │             imageAttach?)              │
│  isStreaming: boolean           │  appendToken(token)                   │
│  selectedModel: string          │  setStreaming(bool)                   │
│  streamError: string | null     │  setStreamError(error)                │
│                                 │  setModel(modelId)                    │
│                                 │  clearMessages()                      │
│                                 │  loadMessages(messages)               │
├─────────────────────────────────┴───────────────────────────────────────┤
│  ChatMessage = {                                                         │
│    id: string,             // uuid                                      │
│    role: 'user' | 'assistant',                                          │
│    content: string,        // text (markdown)                           │
│    timestamp: number,      // Date.now()                                │
│    attachments?: FileAttachment[],  // file/snippet metadata            │
│    imageAttachments?: ImageAttachment[],  // image data (ephemeral)     │
│  }                                                                       │
├─────────────────────────────────────────────────────────────────────────┤
│  Selector Hooks (Optimized re-rendering)                                 │
│  ──────────────────────────────────────                                  │
│  useMessages(), useIsStreaming(), useSelectedModel(), useStreamError()   │
└─────────────────────────────────────────────────────────────────────────┘
```

### sessionStore (Zustand)

```
┌─────────────────────────────────────────────────────────────────────────┐
│                             sessionStore                                 │
├─────────────────────────────────────────────────────────────────────────┤
│  State                          │  Actions                              │
│  ─────                          │  ───────                              │
│  sessions: Session[]            │  createSession()                      │
│  activeSessionId: string | null │  setActiveSession(id)                 │
│  searchQuery: string            │  deleteSession(id)                    │
│                                 │  updateTitle(id, title)               │
│                                 │  setSearchQuery(query)                │
├─────────────────────────────────┴───────────────────────────────────────┤
│  Session = {                                                             │
│    id: string,             // uuid                                      │
│    title: string,          // Session title (auto-generated from first  │
│                            // message)                                  │
│    createdAt: number,      // Creation time                             │
│    updatedAt: number,      // Last message time                         │
│  }                                                                       │
├─────────────────────────────────────────────────────────────────────────┤
│  Selector Hooks                                                          │
│  ──────────────────────────────────────                                  │
│  useSessions(), useActiveSession(), useSearchQuery()                     │
└─────────────────────────────────────────────────────────────────────────┘
```

### fileContextStore (Zustand)

```
┌─────────────────────────────────────────────────────────────────────────┐
│                          fileContextStore                                │
├─────────────────────────────────────────────────────────────────────────┤
│  State                          │  Actions                              │
│  ─────                          │  ───────                              │
│  attachments: FileAttachment[]  │  addFileAttachment(path, name, text)  │
│  pendingInlineInsert: str|null  │  addSnippetAttachment(path, name,     │
│  autoIncludeActiveFile: boolean │         text, startLine, endLine)     │
│                                 │  setAutoIncludeActiveFile(enabled)     │
│                                 │  removeAttachment(id)                 │
│                                 │  clearAttachments()                   │
│                                 │  consumePendingInlineInsert()          │
├─────────────────────────────────┴───────────────────────────────────────┤
│  FileAttachment = {                                                      │
│    id: string,             // uuid                                      │
│    kind: 'file' | 'snippet',                                            │
│    filePath: string,       // Absolute file path                        │
│    fileName: string,       // Display name                              │
│    content: string,        // File or snippet text                      │
│    startLine?: number,     // Snippet only                              │
│    endLine?: number,       // Snippet only                              │
│  }                                                                       │
├─────────────────────────────────────────────────────────────────────────┤
│  Selector Hooks                                                          │
│  ──────────────────────────────────────                                  │
│  useAttachments(), useAutoIncludeActiveFile()                            │
└─────────────────────────────────────────────────────────────────────────┘
```

### imageAttachmentStore (Zustand)

```
┌─────────────────────────────────────────────────────────────────────────┐
│                       imageAttachmentStore                                │
├─────────────────────────────────────────────────────────────────────────┤
│  State                          │  Actions                              │
│  ─────                          │  ───────                              │
│  images: ImageAttachment[]      │  addImage(dataUrl, mimeType, name)    │
│                                 │  addImages(items[])                    │
│                                 │  removeImage(id)                      │
│                                 │  clearImages()                        │
├─────────────────────────────────┴───────────────────────────────────────┤
│  ImageAttachment = {                                                     │
│    id: string,             // uuid                                      │
│    dataUrl: string,        // data:image/png;base64,...                  │
│    mimeType: string,       // image/png, image/jpeg, etc.               │
│    fileName: string,       // Display name                              │
│    fileSize: number,       // Estimated from base64                     │
│  }                                                                       │
│                                                                          │
│  Validation: MIME (png/jpg/jpeg/gif/webp), size (≤5MB), count (≤10)     │
│  Errors returned as { fileName, reason } for toast display               │
├─────────────────────────────────────────────────────────────────────────┤
│  Selector Hooks                                                          │
│  ──────────────────────────────────────                                  │
│  useImageAttachments()                                                   │
└─────────────────────────────────────────────────────────────────────────┘
```

> **Note:** Image attachments are ephemeral (v1). They are held in memory only
> and not persisted to the database. On session reload, AI responses are visible
> but the original image thumbnails are not displayed.

---

## Component Hierarchy

```
ChatPanel.tsx (Orchestrator)
├── Header
│   ├── HistoryTrigger              # Session title + v -> Open HistoryPopover
│   ├── NewChatButton               # + icon, start new chat
│   └── PanelToggle                 # Collapse/expand right panel (ChevronFirst)
├── MessageList                      # overflow-y-auto, flex-col
│   ├── UserBubble                   # Right-aligned, background bubble (file chips + image thumbs + text)
│   └── AIBubble                     # Left-aligned, markdown rendering
│       ├── (Thinking state)         # Cursor blink during streaming
│       └── CodeBlock                # Code block (syntax highlighting)
│           ├── CodeBlockHeader      # Language name display
│           ├── DiffPreview          # Inline unified diff / create-file preview
│           └── CodeBlockActions     # [Apply] [Copy] [Insert] buttons
├── InputDeck                        # Input area container (border, rounded-md, paste/drag-drop)
│   ├── AutoResizeTextarea           # Auto-height textarea + mention highlight backdrop
│   ├── FileContextChips             # Attached file/snippet chip badges (removable)
│   ├── ImagePreviewChips            # Image thumbnails (56x56, removable on hover)
│   └── UtilityToolbar               # Bottom toolbar
│       ├── ImageAttachButton        # ImagePlus icon -> native file dialog
│       ├── MentionButton            # @ icon -> inserts @ and opens MentionPopover
│       ├── ModelDropdownTrigger     # Text button "GPT-4o v" -> ModelMenu
│       └── SendButton / StopButton  # Send / Stop toggle
└── Overlays (Portals)
    ├── MentionPopover               # @mention file autocomplete popover
    │   └── FileItem                 # File name + relative path
    ├── HistoryPopover               # Session history panel
    │   ├── SearchBar                # Search input
    │   └── SessionList              # Session list
    │       └── SessionItem          # Individual session item
    └── ModelMenu                    # Model selection dropdown
        ├── ModelMenuItem            # Model item (check icon on selection)
        ├── Divider                  # Separator
        └── SettingsMenuItem         # "Settings..." entry point
```

---

## File Reference

| File | Purpose |
|------|---------|
| `ChatPanel.tsx` | Main orchestrator, Header/MessageList/InputDeck composition |
| `components/Header.tsx` | Header area (HistoryTrigger, NewChatButton, PanelToggle) |
| `components/MessageList.tsx` | Message scroll area, flex-col layout |
| `components/UserBubble.tsx` | User message bubble (right, file chips + image thumbnails + text) |
| `components/AIBubble.tsx` | AI response bubble (left, markdown rendering, streaming) |
| `components/CodeBlock.tsx` | Code block with filepath parsing and apply/copy/insert actions |
| `components/DiffPreview.tsx` | Diff viewer and apply-to-file confirmation UI |
| `components/InputDeck.tsx` | Input container (textarea + toolbar + mention popover + file/image chips + paste/drag-drop) |
| `components/AutoResizeTextarea.tsx` | Auto-height textarea with mention highlight backdrop |
| `components/FileContextChips.tsx` | Removable chip badges for attached files/snippets (syncs removal with textarea @mentions) |
| `components/ImagePreviewChips.tsx` | Removable image thumbnails (56x56) for pending image attachments |
| `components/UtilityToolbar.tsx` | Bottom toolbar (image attach, mention with auto-file double-click toggle, model, send) |
| `components/overlays/HistoryPopover.tsx` | Session history popover |
| `components/overlays/ModelMenu.tsx` | Model selection dropdown menu |
| `components/overlays/MentionPopover.tsx` | @mention file autocomplete popover (portal) |
| `hooks/useChat.ts` | Message sending orchestration (IPC → main process → LLM) |
| `hooks/useAutoResize.ts` | Textarea auto-height logic |
| `hooks/useMentionAutocomplete.ts` | @mention trigger detection, file filtering, keyboard navigation |
| `hooks/useCodeInsert.ts` | Code block -> active editor runtime insert with clipboard fallback |
| `hooks/useScrollToBottom.ts` | Message list auto-scroll |
| `stores/chatStore.ts` | Zustand - messages, streaming state, model selection |
| `stores/sessionStore.ts` | Zustand - session list, active session, search |
| `stores/fileContextStore.ts` | Zustand - file/snippet attachments, pending inline inserts, active-file auto-include state |
| `stores/imageAttachmentStore.ts` | Zustand - image attachments with validation (MIME, size, count) |
| `utils/mentionHighlight.ts` | HTML generation for @mention highlighting in textarea backdrop |
| `utils/textareaCaret.ts` | Pixel-level caret position calculation (mirror div technique) |
| `components/ProviderIcon.tsx` | AI provider logo icons |
| `types.ts` | ChatMessage, Session, FileAttachment, FileAttachmentKind, ImageAttachment type definitions |

---

## IPC / API Channels

| Channel | Direction | Purpose |
|---------|-----------|---------|
| `chat:send` | Renderer → Main | Send message (with optional `fileContexts` and `images`), receive streaming response via IPC events |
| `chat:stop` | Renderer → Main | Abort active stream |
| `chat:openImageDialog` | Renderer → Main | Open native file dialog for image selection (png/jpg/gif/webp, 5MB limit) |
| `chat:readAttachment` | Renderer → Main | Read and validate markdown attachment content (`.md/.markdown/.mdx`, max 500KB, non-binary) |
| `chat:session:create` | Renderer → Main | Create a new session |
| `chat:session:getAll` | Renderer → Main | List all chat sessions |
| `chat:session:delete` | Renderer → Main | Delete a session and its messages |
| `chat:session:getMessages` | Renderer → Main | Get messages for a session |
| `chat:messages:getAll` | Renderer → Main | Get all messages across sessions (with limit) |
| `chat:session:updateTitle` | Renderer → Main | Update session title |
| `chat:stream:delta` | Main → Renderer | Streaming token chunk |
| `chat:stream:done` | Main → Renderer | Stream complete (with full content and messageId) |
| `chat:stream:error` | Main → Renderer | Stream error (timeout, empty response, API error) |

> LLM API calls are made from the Electron Main process using user's API keys (BYOK). Sessions and messages are persisted in SQLite (`chat.db`). See [docs/DATABASE.md](../DATABASE.md) for schema.

### Streaming Robustness

The chat handler (`chatHandler.ts`) includes the following error resilience:

- **First-chunk timeout**: A 15-second timeout aborts the stream if no token is received, surfacing connection/API-key issues
- **Empty response detection**: If the stream completes with zero content, an error is sent to the renderer
- **Partial response persistence**: If the stream errors after receiving some tokens, the partial assistant response is saved to the database
- **DB save resilience**: If saving the assistant message fails, the stream-done event is still sent (without a `messageId`) so the UI is not stuck
- **Max retries disabled**: `maxRetries: 0` on the AI SDK call to fail fast on API errors

---

## Dependencies

| Package | Purpose |
|---------|---------|
| `react-markdown` | AI response markdown rendering |
| `remark-gfm` | GFM (tables, strikethrough, etc.) support |
| `rehype-highlight` | Code block syntax highlighting |
| `diff` | DiffPreview unified line diff rendering |
| `zustand` | State management |
| `lucide-react` | Icons |

---

## Related Files (Outside Feature)

| File | Purpose |
|------|---------|
| `src/main/ai/chatHandler.ts` | LLM streaming chat handler; injects file-aware system prompt when contexts exist, stores display text + structured contexts, then builds enriched content with XML-wrapped contexts only at model-call time |
| `src/main/index.ts` | Chat attachment IPC validation (`chat:readAttachment`) and file-reading guardrails |
| `src/main/ai/db.ts` | SQLite database for session/message persistence |
| `src/main/ai/registry.ts` | AI provider/model registry |
| `src/shared/ai-models.ts` | Stable AI catalog compatibility exports |
| `src/shared/chat-attachment-policy.ts` | Shared attachment validation policy (extensions, size, user-facing validation messages) |
| `src/shared/types.ts` | `ChatSendFileContext`, `ChatSendImageAttachment`, `FileAttachment`, `OpenImageDialogResult`, `ChatReadAttachmentResult` types |
| `src/renderer/layouts/MainLayout.tsx` | ChatPanel right panel container |
| `src/renderer/context/LayoutContext.tsx` | `toggleRight` (PanelToggle), `openRight` (auto-open on snippet send) |
| `src/renderer/features/editor/components/EditorPane.tsx` | Code insert target + ⌘L snippet send (auto-opens right panel) |
| `src/renderer/features/editor/stores/editorRuntimeStore.ts` | Active editor runtime registration for inline insert |
| `src/renderer/features/editor/components/bubble-toolbar/BubbleToolbar.tsx` | "Add to Chat" button for selected text (auto-opens right panel) |
| `src/renderer/features/editor/utils/editorSelection.ts` | Extract selected text with line numbers from editor |
| `src/renderer/features/editor/stores/tabStore.ts` | Active tab info (referenced during insert and snippet context) |
| `src/renderer/features/explorer/stores/workspaceStore.ts` | File list for @mention autocomplete |
