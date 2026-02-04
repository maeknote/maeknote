# Chat Feature

> AI 채팅 패널 — 메시지 스트리밍, 모델 선택, 세션 히스토리 구현 문서

---

## System Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│                              Renderer Process                            │
│  ┌─────────────────────────────────────────────────────────────────┐    │
│  │  ChatPanel.tsx (Orchestrator)                                    │    │
│  │  ┌─────────────────────────────────────────────────────────────┐│    │
│  │  │ Header                                                      ││    │
│  │  │  ┌────────────────┐  ┌────────────┐  ┌──────────────────┐  ││    │
│  │  │  │HistoryTrigger  │  │ ModelBadge │  │  NewChatButton   │  ││    │
│  │  │  │ (title + ▾)    │  │ (label)    │  │  (+ icon)        │  ││    │
│  │  │  └────────────────┘  └────────────┘  └──────────────────┘  ││    │
│  │  └─────────────────────────────────────────────────────────────┘│    │
│  │  ┌─────────────────────────────────────────────────────────────┐│    │
│  │  │ MessageList (ScrollArea, flex-col-reverse)                  ││    │
│  │  │  ┌───────────────────────────────────────────────────────┐  ││    │
│  │  │  │ UserBubble (우측 정렬, plain text)                      │  ││    │
│  │  │  └───────────────────────────────────────────────────────┘  ││    │
│  │  │  ┌───────────────────────────────────────────────────────┐  ││    │
│  │  │  │ AIBubble (좌측 정렬, markdown 렌더링)                   │  ││    │
│  │  │  │  ├── Thinking State (커서 깜빡임 / 스트리밍 표시)        │  ││    │
│  │  │  │  └── CodeBlock                                        │  ││    │
│  │  │  │      ├── Header (언어명: ts, python ...)               │  ││    │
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
│  │  │  │  [+ Attach] [@ Mention]  [Model ▾]       [Send/Stop] │  ││    │
│  │  │  └───────────────────────────────────────────────────────┘  ││    │
│  │  └─────────────────────────────────────────────────────────────┘│    │
│  └─────────────────────────────────────────────────────────────────┘    │
│                                                                          │
│  ┌───────────────────────┐     ┌─────────────────────────────────┐      │
│  │        Hooks          │     │           Stores (Zustand)       │      │
│  │  ┌─────────────────┐  │     │  ┌─────────────┐ ┌───────────┐  │      │
│  │  │ useChat         │  │◄───►│  │ chatStore   │ │sessionStr │  │      │
│  │  │ useAutoResize   │  │     │  │ - messages  │ │- sessions │  │      │
│  │  │ useCodeInsert   │  │     │  │ - streaming │ │- activeId │  │      │
│  │  │ useSessionNav   │  │     │  │ - model     │ │- title    │  │      │
│  │  └─────────────────┘  │     │  └─────────────┘ └───────────┘  │      │
│  └───────────────────────┘     └─────────────────────────────────┘      │
│              │ API (fetch / SSE)                                          │
└──────────────┼───────────────────────────────────────────────────────────┘
               │
┌──────────────▼───────────────────────────────────────────────────────────┐
│                              Backend (FastAPI)                             │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────────────┐   │
│  │  /chat/stream   │  │  /sessions      │  │  LLM Provider Router   │   │
│  │  (SSE endpoint) │  │  (CRUD)         │  │  (Anthropic, OpenAI..) │   │
│  └─────────────────┘  └─────────────────┘  └─────────────────────────┘   │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## Data Flow Diagrams

### 1. 메시지 전송 & 스트리밍 응답 Flow

```
┌──────────┐     ┌──────────────────┐     ┌─────────────────┐     ┌──────────────┐
│  User    │     │  InputDeck       │     │   chatStore     │     │   Backend    │
└────┬─────┘     └────────┬─────────┘     └────────┬────────┘     └──────┬───────┘
     │                    │                        │                     │
     │  Enter / Click     │                        │                     │
     │   Send             │                        │                     │
     │ ──────────────────►│                        │                     │
     │                    │                        │                     │
     │                    │ addMessage(user)        │                     │
     │                    │ ──────────────────────►│                     │
     │                    │                        │                     │
     │                    │ setStreaming(true)      │                     │
     │                    │ ──────────────────────►│                     │
     │                    │                        │                     │
     │                    │                        │  POST /chat/stream  │
     │                    │                        │ ───────────────────►│
     │                    │                        │                     │
     │                    │                        │  SSE: token chunks  │
     │                    │                        │ ◄────────────────── │
     │                    │                        │                     │
     │                    │                        │ appendToken()       │
     │                    │                        │ (반복, chunk마다)    │
     │                    │                        │──────────►          │
     │                    │                        │                     │
     │                    │                        │  SSE: [DONE]        │
     │                    │                        │ ◄────────────────── │
     │                    │                        │                     │
     │                    │ setStreaming(false)     │                     │
     │                    │ ──────────────────────►│                     │
     │                    │                        │                     │
     │◄──────────────────── UI Update: AIBubble 렌더링 완료 ──────────────
```

### 2. 스트리밍 중단 Flow

```
┌──────────┐     ┌──────────────────┐     ┌─────────────────┐
│  User    │     │  InputDeck       │     │   chatStore     │
└────┬─────┘     └────────┬─────────┘     └────────┬────────┘
     │                    │                        │
     │  Click StopButton  │                        │
     │ ──────────────────►│                        │
     │                    │                        │
     │                    │ abortStream()           │
     │                    │ ──────────────────────►│
     │                    │                        │
     │                    │                        │ AbortController
     │                    │                        │   .abort()
     │                    │                        │──────────►
     │                    │                        │
     │                    │ setStreaming(false)     │
     │                    │ ──────────────────────►│
     │                    │                        │
     │◄─── UI: StopButton → SendButton 전환 ───────
```

### 3. 모델 변경 Flow

```
┌──────────┐     ┌──────────────────┐     ┌─────────────────┐     ┌──────────────┐
│  User    │     │  ModelDropdown   │     │   chatStore     │     │   Header     │
└────┬─────┘     └────────┬─────────┘     └────────┬────────┘     └──────┬───────┘
     │                    │                        │                     │
     │  Click trigger     │                        │                     │
     │  (Model ▾)         │                        │                     │
     │ ──────────────────►│                        │                     │
     │                    │                        │                     │
     │                    │ Open ModelMenu         │                     │
     │                    │────────────►           │                     │
     │                    │                        │                     │
     │  Select model      │                        │                     │
     │ ──────────────────►│                        │                     │
     │                    │                        │                     │
     │                    │ setModel(modelId)       │                     │
     │                    │ ──────────────────────►│                     │
     │                    │                        │                     │
     │                    │                        │  state changed      │
     │                    │                        │ ───────────────────►│
     │                    │                        │                     │
     │◄──── ModelBadge 텍스트 업데이트 ──────────────────────────────────
```

### 4. 세션 히스토리 네비게이션 Flow

```
┌──────────┐     ┌──────────────────┐     ┌─────────────────┐     ┌──────────────┐
│  User    │     │ HistoryTrigger   │     │  sessionStore   │     │  chatStore   │
└────┬─────┘     └────────┬─────────┘     └────────┬────────┘     └──────┬───────┘
     │                    │                        │                     │
     │  Click trigger     │                        │                     │
     │ ──────────────────►│                        │                     │
     │                    │                        │                     │
     │                    │ Open HistoryPopover    │                     │
     │                    │────────────►           │                     │
     │                    │                        │                     │
     │  Select session    │                        │                     │
     │ ──────────────────►│                        │                     │
     │                    │                        │                     │
     │                    │ setActiveSession(id)    │                     │
     │                    │ ──────────────────────►│                     │
     │                    │                        │                     │
     │                    │                        │ loadMessages(id)    │
     │                    │                        │ ───────────────────►│
     │                    │                        │                     │
     │                    │                        │ setMessages(msgs)   │
     │                    │                        │ ◄────────────────── │
     │                    │                        │                     │
     │◄──── UI Update: MessageList + Header 제목 갱신 ──────────────────
```

### 5. 코드 블록 Insert Flow (Chat → Editor)

```
┌──────────┐     ┌──────────────────┐     ┌─────────────────┐     ┌──────────────┐
│  User    │     │   CodeBlock      │     │  useCodeInsert  │     │  EditorPane  │
└────┬─────┘     └────────┬─────────┘     └────────┬────────┘     └──────┬───────┘
     │                    │                        │                     │
     │  Click [Insert]    │                        │                     │
     │ ──────────────────►│                        │                     │
     │                    │                        │                     │
     │                    │ insertToEditor(code)    │                     │
     │                    │ ──────────────────────►│                     │
     │                    │                        │                     │
     │                    │                        │ get active editor   │
     │                    │                        │ instance             │
     │                    │                        │──────────►          │
     │                    │                        │                     │
     │                    │                        │ insertContent()     │
     │                    │                        │ ───────────────────►│
     │                    │                        │                     │
     │◄──── 에디터 커서 위치에 코드 삽입 완료 ───────────────────────────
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
│  abortController: AbortCtrl    │  abortStream()                        │
│    | null                       │  setModel(modelId)                    │
│                                 │  clearMessages()                      │
│                                 │  loadMessages(messages)               │
├─────────────────────────────────┴───────────────────────────────────────┤
│  ChatMessage = {                                                         │
│    id: string,             // uuid                                      │
│    role: 'user' | 'assistant',                                          │
│    content: string,        // 텍스트 (markdown)                          │
│    timestamp: number,      // Date.now()                                │
│  }                                                                       │
│                                                                          │
│  ModelId = 'gpt-4o' | 'claude-3.5-sonnet' | 'llama-3-local' | ...      │
├─────────────────────────────────────────────────────────────────────────┤
│  Selector Hooks (optimized re-renders)                                   │
│  ──────────────────────────────────────                                  │
│  useMessages(), useIsStreaming(), useSelectedModel()                     │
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
│    title: string,          // 세션 제목 (첫 메시지 기반 자동 생성)         │
│    createdAt: number,      // 생성 시각                                  │
│    updatedAt: number,      // 마지막 메시지 시각                          │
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
│   ├── HistoryTrigger              # 세션 제목 + ▾ → HistoryPopover 열기
│   ├── ModelBadge                  # 현재 모델명 텍스트 라벨 (읽기 전용)
│   └── NewChatButton              # + 아이콘, 새 대화 시작
├── MessageList                     # ScrollArea, flex-col-reverse
│   ├── UserBubble                  # 우측 정렬, plain text
│   └── AIBubble                    # 좌측 정렬, markdown 렌더링
│       ├── (Thinking State)        # 스트리밍 중 커서 깜빡임
│       └── CodeBlock               # 코드 블록 (syntax highlight)
│           ├── CodeBlockHeader     # 언어명 표시
│           └── CodeBlockActions    # [Copy] [Insert] 버튼
├── InputDeck                       # 입력 영역 컨테이너 (border, rounded-md)
│   ├── AutoResizeTextarea          # 자동 높이 조절 텍스트 입력
│   └── UtilityToolbar              # 하단 도구 모음
│       ├── AttachButton            # + 아이콘 (파일 첨부)
│       ├── MentionButton           # @ 아이콘 (멘션)
│       ├── ModelDropdownTrigger    # 텍스트 버튼 "GPT-4o ▾" → ModelMenu
│       └── SendButton / StopButton # 전송 / 중단 토글
└── Overlays (Portals)
    ├── HistoryPopover              # 세션 히스토리 패널
    │   ├── SearchBar               # 검색 입력
    │   └── SessionList             # 세션 목록
    │       └── SessionItem         # 개별 세션 항목
    └── ModelMenu                   # 모델 선택 드롭다운
        ├── ModelMenuItem           # 모델 항목 (선택 시 체크 아이콘)
        ├── Divider                 # 구분선
        └── SettingsMenuItem        # "Settings..." 진입점
```

---

## File Reference

| File | Purpose |
|------|---------|
| `ChatPanel.tsx` | 메인 오케스트레이터, Header/MessageList/InputDeck 조합 |
| `components/Header.tsx` | 헤더 영역 (HistoryTrigger, ModelBadge, NewChatButton) |
| `components/MessageList.tsx` | 메시지 스크롤 영역, flex-col-reverse 레이아웃 |
| `components/UserBubble.tsx` | 사용자 메시지 버블 (우측, plain text) |
| `components/AIBubble.tsx` | AI 응답 버블 (좌측, markdown 렌더링, 스트리밍) |
| `components/CodeBlock.tsx` | 코드 블록 (syntax highlight + Copy/Insert 액션) |
| `components/InputDeck.tsx` | 입력 컨테이너 (textarea + toolbar) |
| `components/AutoResizeTextarea.tsx` | 자동 높이 조절 textarea |
| `components/UtilityToolbar.tsx` | 하단 도구 모음 (Attach, Mention, Model, Send) |
| `components/overlays/HistoryPopover.tsx` | 세션 히스토리 팝오버 |
| `components/overlays/ModelMenu.tsx` | 모델 선택 드롭다운 메뉴 |
| `hooks/useChat.ts` | 메시지 전송 & SSE 스트리밍 처리 |
| `hooks/useAutoResize.ts` | textarea 자동 높이 조절 로직 |
| `hooks/useCodeInsert.ts` | 코드 블록 → 에디터 삽입 브릿지 |
| `hooks/useSessionNav.ts` | 세션 생성/전환/삭제 로직 |
| `stores/chatStore.ts` | Zustand — 메시지, 스트리밍 상태, 모델 선택 |
| `stores/sessionStore.ts` | Zustand — 세션 목록, 활성 세션, 검색 |
| `utils/markdown.ts` | AI 응답 markdown 파싱/렌더링 유틸리티 |
| `utils/streamParser.ts` | SSE 스트림 파싱 유틸리티 |
| `types.ts` | ChatMessage, Session, ModelId 등 타입 정의 |

---

## IPC / API Channels

| Endpoint | Direction | Purpose |
|----------|-----------|---------|
| `POST /chat/stream` | FE→BE | 메시지 전송, SSE 스트리밍 응답 수신 |
| `GET /sessions` | FE→BE | 세션 목록 조회 |
| `POST /sessions` | FE→BE | 새 세션 생성 |
| `GET /sessions/:id/messages` | FE→BE | 세션별 메시지 히스토리 조회 |
| `DELETE /sessions/:id` | FE→BE | 세션 삭제 |
| `PATCH /sessions/:id` | FE→BE | 세션 제목 수정 |

> FE→BE: Renderer에서 FastAPI 백엔드로의 HTTP 요청

---

## Dependencies

| Package | Purpose |
|---------|---------|
| `react-markdown` | AI 응답 markdown 렌더링 |
| `remark-gfm` | GFM (테이블, 취소선 등) 지원 |
| `rehype-highlight` | 코드 블록 syntax highlighting |
| `zustand` | 상태 관리 (이미 설치됨) |
| `lucide-react` | 아이콘 (이미 설치됨) |

---

## Related Files (Outside Feature)

| File | Purpose |
|------|---------|
| `FE/src/renderer/layouts/MainLayout.tsx` | ChatPanel 우측 패널 컨테이너 |
| `FE/src/renderer/layouts/LayoutContext.tsx` | `isRightCollapsed` 상태 |
| `FE/src/renderer/features/editor/components/EditorPane.tsx` | 코드 삽입 대상 (Insert 기능) |
| `FE/src/renderer/features/editor/stores/tabStore.ts` | 활성 탭 정보 (Insert 시 참조) |
| `BE/main.py` | FastAPI 서버 엔트리포인트 |
