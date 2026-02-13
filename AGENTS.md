# MAEK 문서 맵

> AI 에이전트와 개발자를 위한 진입점. 필요한 정보를 찾기 위한 탐색 가이드로 활용하세요.

---

## 프로젝트 개요

**MAEK**는 AI-Native Context Engine입니다. 로컬 파일 관리와 AI 기반 추론을 결합한 데스크톱 전용, 로컬 우선 생산성 도구입니다.

| 기술 | 스택 |
|------|------|
| 런타임 | Electron + React 19 + TypeScript + Vite |
| 상태 관리 | Zustand (클라이언트) + TanStack Query (서버) |
| 스타일링 | Tailwind CSS + Shadcn/UI |
| LLM | BYOK (Anthropic, OpenAI, Google, Groq, Mistral, Cohere) |

---

## 문서 탐색

### 시스템 아키텍처

| 문서 | 설명 |
|------|------|
| [ARCHITECTURE.md](./ARCHITECTURE.md) | 시스템 토폴로지, 로컬 아키텍처, 데이터 흐름 |
| [docs/design-docs/](./docs/design-docs/) | 설계 결정 및 근거 |

### 개발 가이드

| 문서 | 설명 |
|------|------|
| [docs/FRONTEND.md](./docs/FRONTEND.md) | React 19 + Electron 규칙, IPC 패턴, 상태 관리 |
| [docs/DESIGN.md](./docs/DESIGN.md) | UI 디자인 토큰, 색상 팔레트, 타이포그래피, 효과 |

### 기능별 문서

| 기능 | 문서 | 설명 |
|------|------|------|
| Editor | [docs/features/editor.md](./docs/features/editor.md) | Tiptap 텍스트 에디터, 탭 시스템, 슬래시 커맨드 |
| Explorer | [docs/features/explorer.md](./docs/features/explorer.md) | 파일 트리 사이드바, 드래그 앤 드롭, 컨텍스트 메뉴 |
| Settings | [docs/features/settings.md](./docs/features/settings.md) | 앱 설정, API 키, 워크스페이스 관리 |
| Chat | [docs/features/chat.md](./docs/features/chat.md) | AI 채팅 패널, 스트리밍, 세션 히스토리 |

### 계획 및 추적

| 문서 | 설명 |
|------|------|
| [docs/exec-plans/active/](./docs/exec-plans/active/) | 진행 중인 작업 |
| [docs/exec-plans/completed/](./docs/exec-plans/completed/) | 완료된 작업 |
| [docs/exec-plans/tech-debt-tracker.md](./docs/exec-plans/tech-debt-tracker.md) | 기술 부채 추적 |
| [docs/QUALITY_SCORE.md](./docs/QUALITY_SCORE.md) | 도메인별 품질 지표 |

### 참조 자료

| 문서 | 설명 |
|------|------|
| [docs/product-specs/](./docs/product-specs/) | 제품 사양서 |
| [docs/references/](./docs/references/) | 외부 라이브러리 가이드 |

---

## 빠른 참조

### 주요 파일

| 파일 | 용도 |
|------|------|
| `src/main/index.ts` | Electron 메인 프로세스, IPC 핸들러 |
| `src/preload/index.ts` | 보안 브릿지, API 노출 |
| `src/shared/types.ts` | IPC 통신 타입 |
| `src/shared/constants.ts` | IPC 채널명 상수 |
| `src/renderer/shared/design/index.ts` | 디자인 시스템 토큰 export |
| `src/renderer/shared/components/index.ts` | 공유 UI 컴포넌트 export |

### 일반적인 워크플로우

**새 IPC 채널 추가:**
1. `src/shared/types.ts`에 타입 정의
2. `src/shared/constants.ts`에 채널명 추가
3. `src/main/index.ts`에 핸들러 구현
4. `src/preload/index.ts`를 통해 노출

**새 기능 추가:**
1. `src/renderer/features/<feature-name>/` 폴더 생성
2. `index.ts` 배럴 export 추가
3. `docs/features/<feature-name>.md`에 문서화

---

## 핵심 신념

[docs/design-docs/core-beliefs.md](./docs/design-docs/core-beliefs.md)에서 운영 원칙을 확인하세요.

**주요 원칙:**
- **Stateless 마인드셋**: 이전 대화의 컨텍스트에 의존하지 않음
- **코드 먼저 검토**: 코드 작성 전 인접 파일을 읽어 기존 스타일 파악
- **타입 안전성**: 로직, 아키텍처, 타입 안전성에 집중

---

## Claude / AI 어시스턴트용

이 코드베이스 작업에 대한 구체적인 지침은 [CLAUDE.md](./CLAUDE.md)를 참조하세요.
