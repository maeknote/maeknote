# 에디터 기능

> 탭 시스템 구현이 포함된 Tiptap 기반 텍스트 에디터

---

## 시스템 개요

```
┌─────────────────────────────────────────────────────────────────────────┐
│                              Renderer 프로세스                            │
│  ┌─────────────────────────────────────────────────────────────────┐    │
│  │  Editor.tsx (오케스트레이터)                                      │    │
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
│  │  │  │BubbleToolbar │ │ 콘텐츠 영역                             │││    │
│  │  │  │ + LinkInput  │ │  - 제목 (H1-H3)                        │││    │
│  │  │  └──────────────┘ │  - 테이블 (그립 핸들 + 컨텍스트 메뉴)   │││    │
│  │  │  ┌──────────────┐ │  - 코드 블록 (구문 강조)               │││    │
│  │  │  │LinkHoverMenu │ │  - 태스크 리스트 (체크리스트)          │││    │
│  │  │  └──────────────┘ │  - 슬래시 명령 메뉴 (/)                │││    │
│  │  │                   └────────────────────────────────────────┘││    │
│  │  └─────────────────────────────────────────────────────────────┘│    │
│  └─────────────────────────────────────────────────────────────────┘    │
│                                                                          │
│  ┌───────────────────────┐     ┌─────────────────────────────────┐      │
│  │          훅           │     │         스토어 (Zustand)          │      │
│  │  ┌─────────────────┐  │     │  ┌─────────────┐ ┌───────────┐  │      │
│  │  │ useTabBridge    │  │<--->│  │  tabStore   │ │tableStore │  │      │
│  │  │ useTestFile     │  │     │  │ - tabs[]    │ │- menuState│  │      │
│  │  └─────────────────┘  │     │  │ - activeTab │ │- grips    │  │      │
│  │                       │     │  └─────────────┘ └───────────┘  │      │
│  └───────────────────────┘     └─────────────────────────────────┘      │
│              │ IPC (window.api)                                          │
└──────────────┼───────────────────────────────────────────────────────────┘
               │
┌──────────────▼───────────────────────────────────────────────────────────┐
│                              Main 프로세스                                 │
│  ┌─────────────────┐  ┌─────────────────┐                                │
│  │  IPC 핸들러      │  │  fs/promises    │                                │
│  │  - fs:file:read │  │  - readFile     │                                │
│  │  - fs:file:write│  │  - writeFile    │                                │
│  │  - fs:file:move │  │  - rename       │                                │
│  └─────────────────┘  └─────────────────┘                                │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## 데이터 흐름 다이어그램

### 1. 파일 열기 흐름 (Explorer -> Editor)

```
┌──────────┐     ┌──────────────────┐     ┌─────────────────┐     ┌──────────────┐
│   사용자  │     │     Explorer     │     │  workspaceStore │     │  useTabBridge│
└────┬─────┘     └────────┬─────────┘     └────────┬────────┘     └──────┬───────┘
     │                    │                        │                     │
     │  파일 클릭          │                        │                     │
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
     │                    │                        │                     │ <── 콘텐츠
     │                    │                        │                     │
     │                    │                        │                     │ tabStore.openTab()
     │                    │                        │                     │──────────>
     │                    │                        │                     │
     │<──────────────────── UI 업데이트: 에디터에 콘텐츠 표시 ────────────────────────
```

### 2. 탭 생명주기 흐름 (Preview / Pinned)

```
┌──────────────────────────────────────────────────────────────────────────┐
│                           탭 상태                                          │
│                                                                          │
│   ┌─────────────┐  더블클릭  ┌─────────────┐                            │
│   │   PREVIEW   │ ─────────> │   PINNED    │                            │
│   │  (임시)      │  또는 편집 │   (영구)     │                            │
│   │             │           │             │                            │
│   │ • 다음 프리  │           │ • 탭 바에    │                            │
│   │   뷰로 교체  │           │   유지됨     │                            │
│   │             │           │ • 더티 상태  │                            │
│   └─────────────┘           │   추적       │                            │
│                              └─────────────┘                            │
│   싱글 클릭: 프리뷰 탭으로 열림                                           │
│                                                                          │
│   더블 클릭 또는 편집: 탭 고정                                            │
└──────────────────────────────────────────────────────────────────────────┘
```

### 3. 저장 흐름

```
┌──────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│   사용자  │     │  EditorPane  │     │  Editor.tsx  │     │     IPC      │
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
     │                  │                    │ writeFile()        │
     │                  │                    │───────────────────>│
     │                  │                    │                    │
     │                  │                    │ <─── 성공          │
     │                  │                    │                    │
     │                  │                    │ markSaved()        │
     │                  │                    │──────────>         │
```

### 4. 더티 감지 흐름

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│   Tiptap     │     │  EditorPane  │     │   tabStore   │     │    TabBar    │
└──────┬───────┘     └──────┬───────┘     └──────┬───────┘     └──────┬───────┘
       │                    │                    │                    │
       │  onUpdate 이벤트   │                    │                    │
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
       │                    │                    │    더티 표시기      │
       │                    │                    │    (점) 표시        │
```

---

## 상태 관리

### tabStore (Zustand)

```
┌─────────────────────────────────────────────────────────────────────────┐
│                              tabStore                                    │
├─────────────────────────────────────────────────────────────────────────┤
│  상태                            │  액션                                 │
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
│    id: string,             // 절대 파일 경로 (고유 ID)                    │
│    name: string,           // 확장자 포함 파일명                          │
│    parentName: string,     // 상위 폴더명 (중복 구분용)                   │
│    content: string,        // 현재 에디터 콘텐츠 (마크다운)               │
│    savedContent: string,   // 마지막 저장 시 콘텐츠 (더티 감지)           │
│    isPreview: boolean,     // 프리뷰 탭 (다음 프리뷰로 교체됨)            │
│  }                                                                       │
├─────────────────────────────────────────────────────────────────────────┤
│  셀렉터 훅 (최적화된 리렌더링)                                            │
│  ──────────────────────────────────────                                  │
│  useTabs(), useActiveTabId(), useActiveTab(), useDuplicateNames()       │
└─────────────────────────────────────────────────────────────────────────┘
```

### tableStore (Zustand)

```
┌─────────────────────────────────────────────────────────────────────────┐
│                             tableStore                                   │
├─────────────────────────────────────────────────────────────────────────┤
│  상태                            │  액션                                 │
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
│  참고: 테이블 UI 상태 관리 (그립 핸들, 컨텍스트 메뉴, 호버).              │
│  그립은 더블클릭 시 표시; 컨텍스트 메뉴는 그립 클릭 시 표시.              │
└─────────────────────────────────────────────────────────────────────────┘
```

### 데이터 변환

```
JSON 문서 (Tiptap)                    마크다운 파일 (.md)
┌─────────────────────────┐              ┌─────────────────────────────┐
│ { type: 'doc',          │              │ # 제목 1                    │
│   content: [            │              │                             │
│     { type: 'heading',  │   serialize  │ **굵은** 텍스트입니다.       │
│       attrs: {level: 1},│ ───────────> │                             │
│       content: [...] }, │              │ | 열 1 | 열 2 |             │
│     { type: 'paragraph',│              │ |------|------|             │
│       content: [...] }, │              │ | 데이터| 데이터|            │
│     { type: 'table',    │              │                             │
│       content: [...] }  │   parse      │ ```python                   │
│   ]                     │ <─────────── │ print("hello")              │
│ }                       │              │ ```                         │
└─────────────────────────┘              └─────────────────────────────┘
         ▲                                           │
         │                                           │
    EditorPane                                  파일 시스템
    (메모리)                                    (디스크)
```

---

## 컴포넌트 계층 구조

```
Editor.tsx (오케스트레이터)
├── TabBar.tsx                     # 드래그 드롭 재정렬이 있는 탭 스트립
│   ├── Tab.tsx                    # 개별 탭 (preview, pinned, dirty 상태)
│   └── NewNoteMenu.tsx            # 파일 생성/열기 드롭다운
├── TitleBar.tsx                   # 에디터 헤더의 편집 가능한 파일명
├── Breadcrumb.tsx                 # 파일 경로 표시
├── FilePicker.tsx                 # 기존 파일 열기 모달
└── EditorPane.tsx                 # Tiptap 에디터 래퍼
    ├── BubbleToolbar.tsx          # 텍스트 선택 시 플로팅 툴바
    │   ├── Bold / Italic / Strikethrough / Code 버튼
    │   ├── Link 버튼 -> LinkInput.tsx (URL 입력)
    │   └── 제목 선택기 (H1-H3)
    ├── LinkHoverMenu.tsx          # 링크 호버 팝업 (URL + 편집/해제)
    ├── TableOverlay.tsx           # 테이블 컨트롤 컨테이너
    │   ├── RowGrip.tsx            # 행 핸들 (왼쪽)
    │   ├── ColumnGrip.tsx         # 열 핸들 (상단)
    │   ├── TableAddButtons.tsx    # 가장자리에 행/열 추가
    │   └── TableContextMenu.tsx   # 우클릭 메뉴 (행/열 추가/삭제)
    └── SlashMenu.tsx              # 명령 팔레트 (SlashCommand 확장 기능)
        └── SlashMenuItem.tsx      # 개별 명령 (아이콘, 제목, 설명)
```

---

## 파일 참조

| 파일 | 용도 |
|------|------|
| `Editor.tsx` | 메인 오케스트레이터, 탭 브릿지, 저장/이름변경 핸들러 |
| `components/TabBar.tsx` | 탭 스트립, 드래그 드롭 재정렬, 사이드바 토글 |
| `components/Tab.tsx` | 개별 탭 (프리뷰 배지, 더티 표시기) |
| `components/TitleBar.tsx` | 에디터 헤더의 편집 가능한 파일명 |
| `components/Breadcrumb.tsx` | 파일 경로 브레드크럼 표시 |
| `components/NewNoteMenu.tsx` | 파일 생성/열기 드롭다운 메뉴 |
| `components/FilePicker.tsx` | 기존 파일 열기 모달 |
| `components/EditorPane.tsx` | Tiptap 초기화, 콘텐츠 렌더링 |
| `components/bubble-toolbar/BubbleToolbar.tsx` | 선택 시 플로팅 툴바 |
| `components/bubble-toolbar/LinkInput.tsx` | 링크 삽입용 URL 입력 |
| `components/link-hover-menu/LinkHoverMenu.tsx` | 링크 호버 팝업 (편집/해제) |
| `components/slash-menu/SlashMenu.tsx` | 명령 팔레트 메뉴 |
| `components/slash-menu/SlashMenuItem.tsx` | 개별 명령 아이템 |
| `components/table/TableOverlay.tsx` | 테이블 컨트롤 컨테이너 |
| `components/table/RowGrip.tsx` | 행 리사이즈/액션 핸들 |
| `components/table/ColumnGrip.tsx` | 열 리사이즈/액션 핸들 |
| `components/table/TableAddButtons.tsx` | 행/열 추가 버튼 |
| `components/table/TableContextMenu.tsx` | 테이블 컨텍스트 메뉴 |
| `hooks/useTabBridge.ts` | Explorer fileOpenIntent -> 탭 시스템 브릿지 |
| `hooks/useTestFile.ts` | 테스트 마크다운 파일용 개발 헬퍼 |
| `stores/tabStore.ts` | Zustand - 탭 상태, preview/pinned 생명주기 |
| `stores/tableStore.ts` | Zustand - 테이블 UI 상태 (그립, 메뉴, 호버) |
| `extensions/index.ts` | 확장 레지스트리 (getEditorExtensions) |
| `extensions/taskListInputRule.ts` | 태스크 리스트용 커스텀 입력 규칙 |
| `extensions/slash-command/slashCommand.ts` | 슬래시 명령 Tiptap 확장 |
| `extensions/slash-command/slashCommandItems.ts` | 명령 정의 |
| `extensions/table/MaekTable.ts` | 커스텀 테이블 확장 |
| `extensions/table/tableCommands.ts` | 테이블 액션 명령 |
| `utils/displayName.ts` | 파일명 포맷팅 유틸리티 |
| `utils/fileIcons.ts` | 파일 타입 아이콘 매핑 |
| `styles/editor.css` | 에디터 CSS (테이블, 코드 블록, 메뉴, 링크) |
| `types.ts` | TypeScript 인터페이스 (TabItem, TableInfo 등) |

---

## IPC 채널

| 채널 | 방향 | 용도 |
|------|------|------|
| `fs:file:read` | R->M | 파일 콘텐츠 읽기 (문자열 반환) |
| `fs:file:write` | R->M | 파일 콘텐츠 쓰기 |
| `fs:file:move` | R->M | 파일 이름 변경 (같은 디렉토리에서 새 이름으로 이동) |

> R->M: Renderer에서 Main으로

---

## Tiptap 확장

| 확장 | 패키지 | 구성 |
|------|--------|------|
| StarterKit | `@tiptap/starter-kit` | `heading: { levels: [1, 2, 3] }`, `codeBlock: false`, `dropcursor: false` |
| Placeholder | `@tiptap/extension-placeholder` | `"명령은 '/'를 입력하세요..."` |
| Markdown | `tiptap-markdown` | `html: false`, `transformPastedText: true` |
| TaskList | `@tiptap/extension-task-list` | - |
| TaskItem | `@tiptap/extension-task-item` | `nested: true` |
| TaskListShortcut | 커스텀 (`taskListInputRule.ts`) | 태스크 리스트 생성 입력 규칙 |
| MaekTable | 커스텀 (`table/MaekTable.ts`) | 수동 열 리사이즈 없음 |
| TableRow | `@tiptap/extension-table-row` | - |
| TableHeader | `@tiptap/extension-table-header` | - |
| TableCell | `@tiptap/extension-table-cell` | - |
| CodeBlockLowlight | `@tiptap/extension-code-block-lowlight` | 일반 언어용 `lowlight`, 기본값: `plaintext` |
| Link | `@tiptap/extension-link` | `openOnClick: false`, `autolink: true`, `linkOnPaste: true` |
| SlashCommand | 커스텀 (`slash-command/slashCommand.ts`) | `/`로 트리거, 명령 팔레트 렌더링 |

### 슬래시 명령 아이템

| 명령 | 설명 | 단축키 | 검색어 |
|------|------|--------|--------|
| 제목 1 | 큰 제목 | # | h1, heading, title |
| 제목 2 | 중간 제목 | ## | h2, heading, subtitle |
| 제목 3 | 작은 제목 | ### | h3, heading |
| 글머리 기호 목록 | 순서 없는 목록 | - | bullet, list, ul |
| 번호 매기기 목록 | 번호 목록 | 1. | ordered, number, list, ol |
| 태스크 리스트 | 체크리스트 | [] | task, todo, checklist, checkbox |
| 인용문 | 블록쿼트 | > | quote, blockquote |
| 테이블 | 3x3 테이블 | - | table, grid |
| 코드 블록 | 구문 강조 | ``` | code, codeblock, pre |
| 구분선 | 가로선 | --- | divider, hr, horizontal, rule, line |

---

## 의존성

| 패키지 | 용도 |
|--------|------|
| `@tiptap/react` | Tiptap용 React 바인딩 |
| `@tiptap/pm` | ProseMirror 코어 (피어 의존성) |
| `@tiptap/starter-kit` | 필수 노드 및 마크 |
| `@tiptap/extension-table-row` | 테이블 행 노드 |
| `@tiptap/extension-table-header` | 테이블 헤더 셀 |
| `@tiptap/extension-table-cell` | 테이블 셀 노드 |
| `@tiptap/extension-code-block-lowlight` | 구문 강조 코드 블록 |
| `@tiptap/extension-placeholder` | 빈 에디터 플레이스홀더 |
| `@tiptap/extension-task-list` | 태스크 리스트 (체크리스트) 지원 |
| `@tiptap/extension-task-item` | 태스크 리스트 아이템 노드 |
| `@tiptap/extension-link` | 링크 핸들링 |
| `lowlight` | 구문 강조 엔진 |
| `tiptap-markdown` | 마크다운 가져오기/내보내기 |
| `zustand` | 상태 관리 |

---

## 관련 파일 (기능 외부)

| 파일 | 용도 |
|------|------|
| `src/main/index.ts` | 파일 작업용 IPC 핸들러 |
| `src/preload/index.ts` | IPC 브릿지 (readFile, writeFile, moveFile) |
| `src/shared/types.ts` | ReadFileResult, WriteFileResult, MoveFileResult 타입 |
| `src/shared/constants.ts` | FILE_READ, FILE_WRITE, FILE_MOVE 채널 |
| `src/renderer/features/explorer/stores/workspaceStore.ts` | fileOpenIntent 구독 |
| `src/renderer/layouts/MainLayout.tsx` | 에디터 패널 컨테이너 |
