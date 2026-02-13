# 프론트엔드 가이드

> React 19 + Electron 아키텍처, 코딩 규칙, 프로젝트 구조

---

## 1. 기술 스택

| 레이어 | 기술 |
|--------|------|
| **런타임** | Electron (Main + Renderer) |
| **프레임워크** | React 19 (Vite) + TypeScript 5.9 |
| **상태 관리** | Zustand (클라이언트), TanStack Query (서버/비동기) |
| **스타일링** | Tailwind CSS + Shadcn/UI |
| **에디터** | Tiptap (ProseMirror 기반) |

---

## 2. 전역 원칙

- **지역성**: 기능에 필요한 모든 것은 해당 기능 폴더에 위치 (UI, 상태, 훅, 서비스, IPC 래퍼)
- **단방향 흐름**: `shared` → `lib` → `features` → `layouts` → `app` → `main.tsx`. 역방향 import 금지
- **기능 격리**: 기능은 `index.ts` 배럴 파일을 통해서만 import, 내부 경로 직접 접근 금지
- **재사용 시 승격**: 기능 폴더에서 시작. 2개 이상의 기능에서 필요할 때만 `components/` 또는 `lib/`로 이동
- **평면 Renderer**: `renderer/` 내부에 중첩된 `src/` 금지

---

## 3. 디렉토리 구조

```
src/
├── main/                     # [Electron Main] Node.js 프로세스
│                             # - 윈도우 관리, IPC 핸들러
│                             # - LLM API 직접 통신
│
├── preload/                  # [Bridge] 보안 IPC 브릿지
│                             # - contextBridge API 노출
│                             # - IPC 채널 타입 정의
│
├── shared/                   # [Shared] Main + Renderer 공통 코드
│   ├── types.ts              # - IPC 인터페이스, 도메인 모델
│   └── constants.ts          # - IPC 채널명
│                             # 주의: 타입/상수만, 로직 금지
│
└── renderer/                 # [Renderer] React UI
    │
    ├── main.tsx              # 진입점 (React를 DOM에 마운트)
    │
    ├── app/                  # [App Core] 전역 설정
    │   ├── App.tsx           # - Provider가 포함된 루트 컴포넌트
    │   ├── providers/        # - Theme, Auth, QueryClient 프로바이더
    │   └── router/           # - 라우팅 로직 (필요시)
    │
    ├── shared/               # [Design System] 토큰 & 공유 컴포넌트
    │   ├── design/           # - 디자인 토큰과 CSS
    │   │   ├── tokens/       # - TypeScript: colors, typography, effects
    │   │   └── css/          # - CSS: variables, effects, global styles
    │   └── components/       # - 공유 UI: Button, Header, Toast 등
    │                         # 참고: 2개 이상 기능에서 사용하는 컴포넌트만
    │
    ├── lib/                  # [Utils] 프레임워크 무관 헬퍼
    │   └── utils.ts          # - cn(), 포매터, 순수 함수
    │                         # 참고: React 없음, 기능 import 없음
    │
    ├── layouts/              # [Layouts] 페이지 수준 템플릿
    │   └── MainLayout.tsx    # - 3열 리사이저블 레이아웃
    │                         # 참고: 구조적 쉘, 비즈니스 로직 없음
    │
    └── features/             # [Features] 비즈니스 로직 도메인
                              # 참고: 각 기능은 자체 완결적
                              # 참고: 내부 구조는 유연함
```

---

## 4. 기능 조직

기능 내부 구조는 **고정되지 않음**. 필요에 따라 폴더 추가:

```
features/<feature-name>/
├── components/     # 기능별 UI
├── hooks/          # 기능별 훅 (useXxx)
├── stores/         # Zustand 스토어
├── api/            # IPC/HTTP 호출 래퍼
├── services/       # 순수 비즈니스 로직 (React 없음)
├── types.ts        # 로컬 타입 (shared/와 분리)
└── index.ts        # 공개 API (필수)
```

**작은 기능** → `components/` + `index.ts`만
**큰 기능** → 필요에 따라 `hooks/`, `stores/`, `api/`, `services/` 추가

---

## 5. TypeScript & 타입 안전성

- 완전하고 명시적인 타입 제공; `any`보다 **타입 별칭** & **인터페이스** 선호
- `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` 활성화
- **IPC 통신 타입**: 항상 `src/shared/types.ts`에 정의 (단일 진실 원천)
- preload 스크립트에서 모든 IPC 통신 채널 타입 지정
- Main과 Renderer 간 타입 정의 중복 금지 - `src/shared` 사용

---

## 6. React 19 패턴

- *함수형, 선언적* React 19 패턴만 사용한 관용적 TypeScript 작성—클래스 컴포넌트 금지
- UI를 작은 조합 가능한 조각으로 분리. 파일당 하나의 React 컴포넌트 또는 훅
- 배럴 파일(`index.ts`)은 공개 API에만 사용
- 가능한 경우 React 19 *컴파일러* (자동 메모이제이션) 활용; 불필요한 `useEffect` 피하기

---

## 7. Electron IPC 패턴

### Main 프로세스
- 모든 파일 시스템 및 네트워크 작업에 `async/await` 사용
- 오류를 우아하게 처리하고 IPC를 통해 구조화된 오류 응답 전송
- Main 프로세스 코드를 모듈화하고 테스트 가능하게 유지

### Renderer 프로세스
- Renderer에서 직접 Node.js API 접근 금지 (보안)
- preload에 정의된 IPC 채널을 통해 항상 Main 프로세스와 통신
- Electron API는 `window.electron` 또는 `window.api` (preload에서) 사용

### IPC 통신
- **모든 IPC 데이터 타입을 `src/shared/types.ts`에 정의** - Main과 Renderer가 동일한 타입 사용
- 오타 방지를 위해 `src/shared/constants.ts`에 IPC 채널명 정의
- preload 스크립트에서 TypeScript 타입과 함께 모든 IPC 채널 정의
- 요청-응답 패턴에는 `ipcMain.handle` / `ipcRenderer.invoke` 사용
- 단방향 메시지에는 `ipcMain.on` / `ipcRenderer.send` 사용
- IPC 핸들러에서 항상 오류 처리하고 구조화된 오류 객체 반환

---

## 8. 상태 관리

| 관심사 | 가이드라인 |
|--------|-----------|
| **클라이언트 상태** | 비서버 상태(UI 상태, 기능 플래그)에 **Zustand** 사용. 각 스토어를 평면적 & 직렬화 가능하게 유지 |
| **서버 데이터** | 비동기 데이터 페칭(백엔드 API 호출)에 **TanStack React Query** 사용. `/lib/queryKeys.ts`에 **쿼리 키** 정의 |
| **IPC 상태** | React Query로 IPC 호출을 래핑하는 커스텀 훅을 사용하여 캐싱 및 상태 관리 |

---

## 9. 오류 처리

- **가드 절**과 조기 반환을 적용하여 중첩 줄이기
- IPC 경계(Main <-> Renderer, Frontend <-> Backend)에서 오류 처리
- 사용자 친화적인 오류 메시지 반환
- React 컴포넌트 오류 처리에 Error Boundaries 사용
- 디버깅을 위해 적절하게 오류 로깅 (Electron 로깅 사용)

---

## 10. 성능

| 영역 | 실천 |
|------|------|
| **렌더링** | React 19 컴파일러 활용; 불필요한 `useEffect` 피하기. 프로파일링 결과 이점이 있을 때만 `React.memo` 사용 |
| **코드 스플리팅** | 라우트 수준 코드 스플리팅에 `React.lazy` + `Suspense` 사용 (라우팅 추가 시) |
| **IPC** | 가능하면 IPC 호출 배치. `send` + `on` 대신 비동기 작업에 `invoke` 사용 |
| **캐싱** | 사용 사례별로 React Query `staleTime` / `cacheTime` 설정. 적절한 경우 IPC 응답 캐시 |

---

## 11. 명명 규칙

| 대상 | 규칙 | 예시 |
|------|------|------|
| 폴더 | `kebab-case` | `file-tree/`, `ai-sidebar/` |
| 컴포넌트 | `PascalCase.tsx` | `FileTreePanel.tsx` |
| 훅 | `useCamelCase.ts` | `useFileSelection.ts` |
| 유틸 | `camelCase.ts` | `formatPath.ts` |
| 상수 | `UPPER_SNAKE_CASE` | `IPC_CHANNELS.ts` |
| 배럴 | `index.ts` | 모든 기능에 필수 |

---

## 12. 안티 패턴

| 하지 말 것 | 이유 |
|-----------|------|
| 기능 내 범용 UI (`features/editor/Button.tsx`) | 기능 간 중복됨 |
| `lib/`가 `features/` import | 단방향 흐름 깨짐 |
| 기능 내부 직접 import (`features/editor/stores/...`) | 내부 구조 변경 시 깨짐 |
| 중첩된 `renderer/src/` 폴더 | 경로 혼란, 평면 원칙 위반 |

---

## 13. 문서화 & 테스팅

- 복잡한 함수에 **JSDoc**; 간결하게 유지
- IPC 채널과 페이로드 문서화
- 각 기능 폴더는 명확한 목적과 경계를 가져야 함
- 유틸리티와 훅에 대한 단위 테스트 작성
- IPC 통신 패턴 테스트
- 컴포넌트 테스트에 React Testing Library 사용
- 테스트에서 Electron API 모킹

---

## 관련 문서

- [docs/DESIGN.md](./DESIGN.md) - UI 디자인 시스템 및 스타일링 가이드라인
- [docs/features/](./features/) - 기능별 문서
- [ARCHITECTURE.md](../ARCHITECTURE.md) - 시스템 아키텍처 개요
