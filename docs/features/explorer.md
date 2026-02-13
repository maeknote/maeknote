# 익스플로러 기능

> 파일 트리 사이드바의 상세 구현 문서

---

## 시스템 개요

```
┌─────────────────────────────────────────────────────────────────────────┐
│                              Renderer 프로세스                            │
│  ┌─────────────────────────────────────────────────────────────────┐    │
│  │  Explorer.tsx (오케스트레이터)                                    │    │
│  │  ┌─────────────────┐  ┌──────────────────────────────────────┐  │    │
│  │  │ FolderSelector  │  │ TreeContainer                        │  │    │
│  │  │                 │  │  ┌─────────────┐ ┌────────────────┐  │  │    │
│  │  │ [폴더 열기]      │  │  │FolderHighlight│ FileTree       │  │    │
│  │  └────────┬────────┘  │  │ (오버레이)   │ │  └─FileNode    │  │    │
│  │           │           │  └─────────────┘ │  (컨텍스트 메뉴)│  │    │
│  │           │           │                  │  (인라인 편집)  │  │    │
│  │           │           │  ExplorerContextMenu (Portal)      │    │
│  └───────────┼───────────┴──────────────────────────────────────┘  │    │
│              │                                                       │    │
│  ┌───────────▼───────────┐     ┌─────────────────────────────────┐  │    │
│  │          훅           │     │         스토어 (Zustand)          │  │    │
│  │  ┌─────────────────┐  │     │  ┌─────────────┐ ┌───────────┐  │  │    │
│  │  │useOpenDirectory │  │<--->│  │workspaceStore│ │dragStore │  │    │
│  │  │useFileWatcher   │  │     │  │ - rootPath   │ │-isDragging│  │    │
│  │  │useMoveFile      │  │     │  │ - files      │ │-dropTarget│  │    │
│  │  │useFileOperations│  │     │  └─────────────┘ └───────────┘  │    │
│  │  │useExplorerShort │  │     │  ┌─────────────┐ ┌───────────┐  │    │
│  │  │  cuts           │  │     │  │contextMenu │ │clipboard │  │    │
│  │  └─────────────────┘  │     │  │  Store      │ │  Store   │  │    │
│  └───────────┬───────────┘     │  └─────────────┘ └───────────┘  │    │
│              │                  └─────────────────────────────────┘    │
└──────────────┼───────────────────────────────────────────────────────┘    │
               │ IPC (window.api)                                           │
┌──────────────▼───────────────────────────────────────────────────────────┐
│                              Main 프로세스                                 │
│  ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────────────┐   │
│  │  IPC 핸들러      │  │  fileWatcher.ts │  │  moveValidation.ts      │   │
│  │  (index.ts)     │  │  (chokidar)     │  │  (fs.rename)            │   │
│  └────────┬────────┘  └────────┬────────┘  └─────────────────────────┘   │
│           │                    │                                          │
│           │           ┌────────▼────────┐                                 │
│           │           │   eventDam.ts   │  <- 배칭 및 중복 제거          │
│           │           │  (debounce)     │                                 │
│           │           └─────────────────┘                                 │
│           │                                                               │
│  ┌────────▼────────────────────────────────────────────────────────────┐ │
│  │                        파일 시스템 (Node.js fs)                       │ │
│  └──────────────────────────────────────────────────────────────────────┘ │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## 데이터 흐름 다이어그램

### 1. 워크스페이스 로딩 흐름

앱 시작 또는 사용자가 "폴더 열기"를 클릭할 때의 흐름

```
┌──────────┐     ┌──────────────────┐     ┌─────────────┐     ┌──────────────┐
│   사용자  │     │   Explorer.tsx   │     │     훅      │     │ Main 프로세스 │
└────┬─────┘     └────────┬─────────┘     └──────┬──────┘     └──────┬───────┘
     │                    │                      │                   │
     │  앱 시작           │                      │                   │
     │ ──────────────────>│                      │                   │
     │                    │                      │                   │
     │                    │  useEffect()         │                   │
     │                    │ ────────────────────>│                   │
     │                    │                      │                   │
     │                    │                      │ getLastWorkspace()│
     │                    │                      │ ─────────────────>│
     │                    │                      │                   │
     │                    │                      │ <─── path | null  │
     │                    │                      │                   │
     │                    │                      │ openWorkspacePath │
     │                    │                      │ ─────────────────>│
     │                    │                      │                   │
     │                    │                      │    ┌──────────────┴──────┐
     │                    │                      │    │ 1. 디렉토리 스캔     │
     │                    │                      │    │ 2. FileNode[] 빌드  │
     │                    │                      │    │ 3. 감시자 시작       │
     │                    │                      │    └──────────────┬──────┘
     │                    │                      │                   │
     │                    │                      │ <── ScanResult    │
     │                    │                      │                   │
     │                    │  setWorkspace()      │                   │
     │                    │ <────────────────────│                   │
     │                    │                      │                   │
     │  <─── UI 업데이트   │                      │                   │
     │      (FileTree)    │                      │                   │
```

### 2. 파일 감시 흐름

외부 파일 변경이 감지되고 UI가 업데이트되는 흐름

```
┌──────────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│  파일 시스템  │     │ Main 프로세스 │     │  eventDam    │     │   Renderer   │
└──────┬───────┘     └──────┬───────┘     └──────┬───────┘     └──────┬───────┘
       │                    │                    │                    │
       │  파일 변경됨       │                    │                    │
       │ ──────────────────>│                    │                    │
       │                    │                    │                    │
       │                    │  chokidar 이벤트   │                    │
       │                    │ ──────────────────>│                    │
       │                    │                    │                    │
       │                    │                    │ ┌────────────────┐ │
       │                    │                    │ │ 이벤트 축적    │ │
       │                    │                    │ │ 100ms 디바운스 │ │
       │                    │                    │ └────────────────┘ │
       │                    │                    │                    │
       │                    │                    │ ┌────────────────┐ │
       │                    │                    │ │ 중복 제거:     │ │
       │                    │                    │ │ add+delete=nop │ │
       │                    │                    │ │ 정렬: del 우선 │ │
       │                    │                    │ └────────────────┘ │
       │                    │                    │                    │
       │                    │                    │  IPC: fs:changes   │
       │                    │                    │ ──────────────────>│
       │                    │                    │                    │
       │                    │                    │    ┌───────────────┴───────┐
       │                    │                    │    │ useFileWatcher        │
       │                    │                    │    │   |                   │
       │                    │                    │    │ applyFileChanges()    │
       │                    │                    │    │   |                   │
       │                    │                    │    │ surgicalUpdate()      │
       │                    │                    │    │   - O(1) 인덱스 조회  │
       │                    │                    │    │   - 최소한의 변경     │
       │                    │                    │    │   |                   │
       │                    │                    │    │ FileTree 리렌더링    │
       │                    │                    │    └───────────────────────┘
```

### 3. 드래그 앤 드롭 흐름

사용자가 파일/폴더를 드래그 앤 드롭할 때의 흐름

```
┌──────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│   사용자  │     │  FileNode    │     │    스토어    │     │ Main 프로세스 │
└────┬─────┘     └──────┬───────┘     └──────┬───────┘     └──────┬───────┘
     │                  │                    │                    │
     │  드래그 시작      │                    │                    │
     │ ────────────────>│                    │                    │
     │                  │                    │                    │
     │                  │ setDragging(true)  │                    │
     │                  │ ──────────────────>│ dragStore          │
     │                  │                    │                    │
     │  폴더 위로        │                    │                    │
     │  드래그           │                    │                    │
     │ ────────────────>│                    │                    │
     │                  │                    │                    │
     │                  │ setDropTarget()    │                    │
     │                  │ ──────────────────>│ dragStore          │
     │                  │                    │    │               │
     │                  │                    │    ▼               │
     │                  │                    │ FolderHighlight    │
     │                  │                    │ 오버레이 렌더링     │
     │                  │                    │                    │
     │  드롭             │                    │                    │
     │ ────────────────>│                    │                    │
     │                  │                    │                    │
     │                  │  FileTree.onMove() │                    │
     │                  │ ──────────────────>│                    │
     │                  │                    │                    │
     │                  │                    │ useMoveFile()      │
     │                  │                    │ ──────────────────>│
     │                  │                    │                    │
     │                  │                    │    ┌───────────────┴───────┐
     │                  │                    │    │ 1. validateMove()     │
     │                  │                    │    │ 2. fs.rename()        │
     │                  │                    │    │ 3. 감시자가 감지      │
     │                  │                    │    └───────────────┬───────┘
     │                  │                    │                    │
     │                  │                    │ <─── fs:changes    │
     │                  │                    │      (자동 업데이트)│
     │                  │                    │                    │
     │                  │ setDragging(false) │                    │
     │                  │ ──────────────────>│ dragStore          │
     │                  │                    │                    │
     │  <─── UI 업데이트 │                    │                    │
```

### 4. 컨텍스트 메뉴 흐름

사용자가 파일이나 폴더를 우클릭할 때의 흐름

```
┌──────────┐     ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│   사용자  │     │  FileNode    │     │contextMenuSt │     │  FileTree    │
└────┬─────┘     └──────┬───────┘     └──────┬───────┘     └──────┬───────┘
     │                  │                    │                    │
     │  우클릭          │                    │                    │
     │ ────────────────>│                    │                    │
     │                  │                    │                    │
     │                  │ openMenu(pos,node) │                    │
     │                  │ ──────────────────>│                    │
     │                  │                    │                    │
     │                  │                    │ ┌────────────────┐ │
     │                  │                    │ │ ExplorerContext │ │
     │                  │                    │ │ Menu (Portal)  │ │
     │                  │                    │ └────────────────┘ │
     │                  │                    │                    │
     │  액션 클릭        │                    │                    │
     │ ────────────────────────────────────────────────────────>│
     │                  │                    │                    │
     │                  │                    │                    │ handleContextMenuAction()
     │                  │                    │                    │ -> useFileOperations()
     │                  │                    │                    │ -> window.api.*
     │                  │                    │                    │
     │                  │                    │ closeMenu()        │
     │                  │                    │ <────────────────── │
```

---

## 상태 관리

### 스토어 아키텍처

```
┌─────────────────────────────────────────────────────────────────────────┐
│                           workspaceStore                                 │
├─────────────────────────────────────────────────────────────────────────┤
│  상태                            │  액션                                 │
│  ─────                          │  ───────                              │
│  rootPath: string | null        │  setWorkspace(result)                 │
│  rootName: string               │  clearWorkspace()                     │
│  files: FileNode[]              │  setSelectedFile(node)                │
│  selectedFile: FileNode | null  │  setFileOpenIntent(intent)            │
│  fileOpenIntent: Intent | null  │  applyFileChanges(changes)            │
│  isLoading: boolean             │  setLoading(bool)                     │
│  isRestoring: boolean           │  setRestoring(bool)                   │
│  error: string | null           │  setError(msg)                        │
│  lastChangeSeq: number          │  setFocusNodeId(id)                   │
│  focusNodeId: string | null     │                                       │
├─────────────────────────────────┴───────────────────────────────────────┤
│  셀렉터 훅 (최적화된 리렌더링)                                            │
│  ──────────────────────────────────────                                  │
│  useFiles(), useRootPath(), useRootName(), useSelectedFile(),           │
│  useWorkspaceLoading(), useWorkspaceRestoring(), useWorkspaceError()    │
└─────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────┐
│                              dragStore                                   │
├─────────────────────────────────────────────────────────────────────────┤
│  상태                            │  액션                                 │
│  ─────                          │  ───────                              │
│  containerLeft: number          │  setContainerLeft(x)                  │
│  isDragging: boolean            │  setDragging(bool)                    │
│  dropTarget: DropTarget | null  │  setDropTarget(target)                │
│                                 │  reset()                              │
├─────────────────────────────────┴───────────────────────────────────────┤
│  DropTarget = { id, rowIndex, visibleDescendantCount, level }           │
└─────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────┐
│                          contextMenuStore                                │
├─────────────────────────────────────────────────────────────────────────┤
│  상태                            │  액션                                 │
│  ─────                          │  ───────                              │
│  isOpen: boolean                │  openMenu(position, node)             │
│  position: { x, y }             │  closeMenu()                          │
│  targetNode: FileNode | null    │                                       │
└─────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────┐
│                           clipboardStore                                 │
├─────────────────────────────────────────────────────────────────────────┤
│  상태                            │  액션                                 │
│  ─────                          │  ───────                              │
│  copiedPath: string | null      │  setCopied(path, isDir)               │
│  copiedIsDir: boolean           │  clearCopied()                        │
└─────────────────────────────────────────────────────────────────────────┘
```

### 데이터 변환

```
FileNode[] (플랫)                    TreeNode[] (중첩)
┌─────────────────────┐              ┌─────────────────────────────┐
│ { id: '/a',         │              │ { id: '/a',                 │
│   name: 'a',        │              │   name: 'a',                │
│   parent: null,     │   buildTree  │   children: [               │
│   isDir: true }     │  ──────────> │     { id: '/a/b',           │
│ { id: '/a/b',       │              │       name: 'b',            │
│   name: 'b',        │              │       children: [...] }     │
│   parent: '/a',     │              │   ]                         │
│   isDir: true }     │              │ }                           │
└─────────────────────┘              └─────────────────────────────┘
         ▲                                       │
         │                                       │
    workspaceStore                         FileTree.tsx
    (플랫으로 저장)                         (중첩으로 렌더링)
```

---

## 컴포넌트 계층 구조

```
Explorer.tsx (오케스트레이터)
├── FolderSelector.tsx            # 폴더 선택 드롭다운
├── TreeContainer.tsx             # 트리 컨테이너 + 루트 드롭 하이라이트
│   ├── FolderHighlight.tsx       # 드롭 타겟 시각적 피드백 오버레이
│   └── FileTree.tsx              # react-arborist 트리
│       ├── FileNode.tsx          # 노드 렌더러 (컨텍스트 메뉴, 인라인 편집)
│       └── ExplorerContextMenu   # 우클릭 메뉴 (body로 Portal)
│           ├── 새 파일            # (폴더 전용)
│           ├── 새 폴더            # (폴더 전용)
│           ├── 복사              # Cmd+C
│           ├── 붙여넣기           # Cmd+V
│           ├── 이름 변경          # Enter
│           └── 휴지통으로 이동    # Cmd+Backspace
```

---

## 파일 참조

| 파일 | 용도 |
|------|------|
| `Explorer.tsx` | 메인 오케스트레이터, 상태 복원, 레이아웃 |
| `components/FileTree.tsx` | react-arborist 래퍼, flat->nested, 모든 핸들러 |
| `components/FileNode.tsx` | 노드 렌더러, 컨텍스트 메뉴, 인라인 이름 변경 |
| `components/FolderSelector.tsx` | 워크스페이스 선택 드롭다운 |
| `components/FolderHighlight.tsx` | 드롭 타겟 오버레이 |
| `components/TreeContainer.tsx` | 적응형 컨테이너 |
| `components/context-menu/ExplorerContextMenu.tsx` | 우클릭 컨텍스트 메뉴 (Liquid Glass) |
| `hooks/useOpenDirectory.ts` | 디렉토리 선택기 IPC 래퍼 |
| `hooks/useFileWatcher.ts` | 파일 변경 구독 생명주기 |
| `hooks/useMoveFile.ts` | 파일 이동 IPC + 토스트 알림 |
| `hooks/useFileOperations.ts` | 파일 작업 (복사, 붙여넣기, 이름변경, 삭제, 생성) |
| `hooks/useExplorerShortcuts.ts` | 키보드 단축키 (Cmd+C, Cmd+V, Enter, Cmd+Backspace) |
| `stores/workspaceStore.ts` | Zustand - 워크스페이스 상태 |
| `stores/dragStore.ts` | Zustand - 드래그 상태 |
| `stores/contextMenuStore.ts` | Zustand - 컨텍스트 메뉴 상태 |
| `stores/clipboardStore.ts` | Zustand - 복사/붙여넣기용 클립보드 |
| `utils/surgicalUpdate.ts` | 효율적인 배열 업데이트 (O(1) 조회, 정렬 유지) |
| `styles/explorer.css` | 컨텍스트 메뉴 Liquid Glass 스타일링 |

---

## 컨텍스트 메뉴 액션

| 액션 | 폴더 | 파일 | 단축키 | IPC 채널 |
|------|:----:|:----:|--------|----------|
| 새 파일 | O | X | - | `fs:file:create` |
| 새 폴더 | O | X | - | `fs:folder:create` |
| 복사 | O | O | `Cmd+C` | (인메모리 클립보드) |
| 붙여넣기 | O | O | `Cmd+V` | `fs:file:copy` |
| 이름 변경 | O | O | `Enter` | `fs:file:move` |
| 휴지통으로 이동 | O | O | `Cmd+Backspace` | `fs:file:delete` |

---

## IPC 채널

| 채널 | 방향 | 용도 |
|------|------|------|
| `dialog:openDirectory` | R->M | 폴더 선택기 열기 |
| `session:getLastWorkspace` | R->M | 저장된 경로 가져오기 |
| `session:setLastWorkspace` | R->M | 워크스페이스 경로 저장 |
| `workspace:openPath` | R->M | 특정 경로 열기 |
| `fs:watch:start` | R->M | 파일 감시자 시작 |
| `fs:watch:stop` | R->M | 파일 감시자 중지 |
| `fs:changes` | M->R | 파일 변경 브로드캐스트 |
| `fs:file:move` | R->M | 파일 또는 폴더 이동/이름변경 |
| `fs:file:delete` | R->M | 파일 삭제 (휴지통으로 이동) |
| `fs:file:copy` | R->M | 파일/폴더 복사 |
| `fs:file:create` | R->M | 새 파일 생성 |
| `fs:folder:create` | R->M | 새 폴더 생성 |

> R->M: Renderer에서 Main으로, M->R: Main에서 Renderer로

---

## 의존성

| 패키지 | 용도 |
|--------|------|
| `react-arborist` | 가상화된 트리 컴포넌트 |
| `react-virtualized-auto-sizer` | 반응형 사이징 |
| `chokidar` | 파일 시스템 감시 (Main) |
| `zustand` | 상태 관리 |
| `lucide-react` | 컨텍스트 메뉴 아이콘 |

---

## 관련 파일 (기능 외부)

| 파일 | 용도 |
|------|------|
| `src/main/index.ts` | IPC 핸들러 |
| `src/main/fs/fileWatcher.ts` | 감시자 구현 |
| `src/main/fs/eventDam.ts` | 이벤트 배칭 |
| `src/main/fs/moveValidation.ts` | 이동 유효성 검사 |
| `src/preload/index.ts` | IPC 브릿지 |
| `src/shared/types.ts` | 공유 타입 |
