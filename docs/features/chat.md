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
│  │  │  │      └── Actions: [Copy] [Insert]                     │  ││    │
│  │  │  └───────────────────────────────────────────────────────┘  ││    │
│  │  └─────────────────────────────────────────────────────────────┘│    │
│  │  ┌─────────────────────────────────────────────────────────────┐│    │
│  │  │ InputDeck (border, rounded-md)                              ││    │
│  │  │  ┌───────────────────────────────────────────────────────┐  ││    │
│  │  │  │ AutoResizeTextarea (min-h ~ max-h)                    │  ││    │
│  │  │  └───────────────────────────────────────────────────────┘  ││    │
│  │  │  ┌───────────────────────────────────────────────────────┐  ││    │
│  │  │  │ UtilityToolbar                                        │  ││    │
│  │  │  │  [+ Attach] [@ Mention]  [Model v]        [Send/Stop] │  ││    │
│  │  │  └───────────────────────────────────────────────────────┘  ││    │
│  │  └─────────────────────────────────────────────────────────────┘│    │
│  └─────────────────────────────────────────────────────────────────┘    │
│                                                                          │
│  ┌───────────────────────┐     ┌─────────────────────────────────┐      │
│  │         Hooks         │     │         Stores (Zustand)         │      │
│  │  ┌─────────────────┐  │     │  ┌─────────────┐ ┌───────────┐  │      │
│  │  │ useChat         │  │<--->│  │ chatStore   │ │sessionStr │  │      │
│  │  │ useAutoResize   │  │     │  │ - messages  │ │- sessions │  │      │
│  │  │ useCodeInsert   │  │     │  │ - streaming │ │- activeId │  │      │
│  │  │ useScrollBottom │  │     │  │ - model     │ │- title    │  │      │
│  │  └─────────────────┘  │     │  └─────────────┘ └───────────┘  │      │
│  └───────────────────────┘     └─────────────────────────────────┘      │
│              │ API (fetch / SSE)                                          │
└──────────────┼───────────────────────────────────────────────────────────┘
               │
┌──────────────▼───────────────────────────────────────────────────────────┐
│                           LLM Providers (Direct)                          │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────────────┐   │
│  │  Anthropic API  │  │  OpenAI API     │  │  Google/Groq/...        │   │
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

### 5. Code Block Insert Flow (Chat -> Editor)

```
┌──────────┐     ┌──────────────────┐     ┌─────────────────┐     ┌──────────────┐
│   User   │     │   CodeBlock      │     │  useCodeInsert  │     │  EditorPane  │
└────┬─────┘     └────────┬─────────┘     └────────┬────────┘     └──────┬───────┘
     │                    │                        │                     │
     │  Click [Insert]    │                        │                     │
     │ ──────────────────>│                        │                     │
     │                    │                        │                     │
     │                    │ insertToEditor(code)   │                     │
     │                    │ ──────────────────────>│                     │
     │                    │                        │                     │
     │                    │                        │ Get active editor   │
     │                    │                        │ instance            │
     │                    │                        │──────────>          │
     │                    │                        │                     │
     │                    │                        │ insertContent()     │
     │                    │                        │ ───────────────────>│
     │                    │                        │                     │
     │<──── Code inserted at editor cursor position ──────────────────────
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
│  messages: ChatMessage[]        │  addMessage(role, content)            │
│  isStreaming: boolean           │  appendToken(token)                   │
│  selectedModel: ModelId         │  setStreaming(bool)                   │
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
│  }                                                                       │
│                                                                          │
│  ModelId = 'gpt-4o' | 'claude-3.5-sonnet' | 'llama-3-local' | ...       │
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

---

## Component Hierarchy

```
ChatPanel.tsx (Orchestrator)
├── Header
│   ├── HistoryTrigger              # Session title + v -> Open HistoryPopover
│   ├── NewChatButton               # + icon, start new chat
│   └── PanelToggle                 # Collapse/expand right panel (ChevronFirst)
├── MessageList                      # overflow-y-auto, flex-col
│   ├── UserBubble                   # Right-aligned, background bubble (bg-black/[0.06])
│   └── AIBubble                     # Left-aligned, markdown rendering
│       ├── (Thinking state)         # Cursor blink during streaming
│       └── CodeBlock                # Code block (syntax highlighting)
│           ├── CodeBlockHeader      # Language name display
│           └── CodeBlockActions     # [Copy] [Insert] buttons
├── InputDeck                        # Input area container (border, rounded-md)
│   ├── AutoResizeTextarea           # Auto-height textarea
│   └── UtilityToolbar               # Bottom toolbar
│       ├── AttachButton             # + icon (file attachment)
│       ├── MentionButton            # @ icon (mentions)
│       ├── ModelDropdownTrigger     # Text button "GPT-4o v" -> ModelMenu
│       └── SendButton / StopButton  # Send / Stop toggle
└── Overlays (Portals)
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
| `components/UserBubble.tsx` | User message bubble (right, background bubble) |
| `components/AIBubble.tsx` | AI response bubble (left, markdown rendering, streaming) |
| `components/CodeBlock.tsx` | Code block (syntax highlighting + copy/insert actions) |
| `components/InputDeck.tsx` | Input container (textarea + toolbar) |
| `components/AutoResizeTextarea.tsx` | Auto-height textarea |
| `components/UtilityToolbar.tsx` | Bottom toolbar (attach, mention, model, send) |
| `components/overlays/HistoryPopover.tsx` | Session history popover |
| `components/overlays/ModelMenu.tsx` | Model selection dropdown menu |
| `hooks/useChat.ts` | Message sending orchestration (IPC → main process → LLM) |
| `hooks/useAutoResize.ts` | Textarea auto-height logic |
| `hooks/useCodeInsert.ts` | Code block -> editor insert bridge |
| `hooks/useScrollToBottom.ts` | Message list auto-scroll |
| `stores/chatStore.ts` | Zustand - messages, streaming state, model selection |
| `stores/sessionStore.ts` | Zustand - session list, active session, search |
| `components/ProviderIcon.tsx` | AI provider logo icons |
| `types.ts` | ChatMessage, Session, ModelId type definitions |

---

## IPC / API Channels

| Channel | Direction | Purpose |
|---------|-----------|---------|
| `chat:send` | Renderer → Main | Send message, receive streaming response via IPC events |
| `chat:stop` | Renderer → Main | Abort active stream |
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
| `zustand` | State management |
| `lucide-react` | Icons |

---

## Related Files (Outside Feature)

| File | Purpose |
|------|---------|
| `src/main/ai/chatHandler.ts` | LLM streaming chat handler (main process) |
| `src/main/ai/db.ts` | SQLite database for session/message persistence |
| `src/main/ai/registry.ts` | AI provider/model registry |
| `src/shared/ai-models.ts` | AI provider & model definitions (shared types + constants) |
| `src/renderer/layouts/MainLayout.tsx` | ChatPanel right panel container |
| `src/renderer/context/LayoutContext.tsx` | `toggleRight` - used by Header PanelToggle |
| `src/renderer/features/editor/components/EditorPane.tsx` | Code insert target (insert feature) |
| `src/renderer/features/editor/stores/tabStore.ts` | Active tab info (referenced during insert) |
