# 설정 기능

> 애플리케이션 구성을 위한 설정 모달

익스플로러 사이드바 하단의 톱니바퀴 아이콘으로 접근.

---

## 구조

```
features/settings/
├── components/
│   ├── SettingsModal.tsx      # Portal 기반 전체 화면 오버레이 모달
│   ├── SettingsSidebar.tsx    # 왼쪽 사이드바 네비게이션 (4개 페이지)
│   ├── GeneralPage.tsx        # 외관, 에디터, 키바인딩
│   ├── IntelligencePage.tsx   # API 키, 모델 선택 및 관리
│   ├── DataPage.tsx           # 워크스페이스 폴더, GitHub, 가져오기
│   ├── AboutPage.tsx          # 앱 정보 및 링크
│   └── ApiKeyInput.tsx        # 프로바이더별 API 키 입력 행
├── hooks/
│   ├── useApiKeys.ts          # IPC를 통한 API 키 로드/저장/삭제
│   └── useInitializeSettings.ts # 앱 시작 시 설정 로드
├── stores/
│   └── settingsStore.ts       # 모달 상태, API 키, 앱 설정 (Zustand)
├── types.ts                   # SettingsPage, ProviderConfig, AppSettings, KeyColor
├── README.md
└── index.ts                   # 공개 API
```

---

## 페이지

| 페이지 | 설명 |
|--------|------|
| 일반 | 외관 (테마, 키 컬러), 에디터 설정 (폰트, 크기, 간격), 키바인딩 참조 |
| 인텔리전스 | LLM API 키 관리, 모델 활성화/비활성화, 기본 모델 선택 |
| 데이터 | 워크스페이스 폴더 관리 (.maek), GitHub 연결, 가져오기 옵션 |
| 정보 | 앱 버전, 웹사이트/GitHub 링크 |

---

## 상태

### 앱 설정 (electron-store로 저장)

| 설정 | 설명 |
|------|------|
| `theme` | Light/Dark/System (다크 모드 곧 출시) |
| `keyColor` | 액센트 색상: red, blue, green, purple, orange, pink |
| `editor.fontFamily` | 에디터 폰트 (곧 출시) |
| `editor.fontSize` | 에디터 폰트 크기 (곧 출시) |
| `editor.lineSpacing` | 에디터 줄 높이 (곧 출시) |
| `defaultModel` | 기본 LLM 모델 ID |
| `enabledModels` | 활성화된 모델 ID 목록 |

### 워크스페이스 관리

설정 기능은 `.maek` 워크스페이스 폴더를 관리합니다:
- 워크스페이스는 `electron-store`에 등록됨
- 각 워크스페이스에는 메타데이터가 있는 `.maek/config.json` 존재
- 데이터 페이지에서 워크스페이스 폴더 추가/제거 지원
- 워크스페이스 목록은 익스플로러 폴더 선택기에 표시

---

## IPC 채널

| 채널 | 용도 |
|------|------|
| `settings:getApiKeys` | 저장된 모든 API 키 로드 |
| `settings:setApiKey` | 프로바이더의 API 키 저장 |
| `settings:deleteApiKey` | 프로바이더의 API 키 제거 |
| `settings:getAppSettings` | 앱 설정 로드 |
| `settings:setAppSettings` | 앱 설정 저장 (부분 업데이트) |
| `workspace:getAll` | 등록된 모든 워크스페이스 가져오기 |
| `workspace:register` | 새 워크스페이스 등록 |
| `workspace:unregister` | 레지스트리에서 워크스페이스 제거 |
| `maek:init` | 워크스페이스에 `.maek` 폴더 초기화 |

---

## 키 컬러 시스템

앱은 CSS 변수를 통한 동적 액센트 색상을 지원합니다:
- 설정 스토어가 `--color-swiss-red` CSS 변수 업데이트
- `useInitializeSettings` 훅을 통해 시작 시 적용
- 사용 가능한 색상: Swiss Red, Blue, Green, Purple, Orange, Pink

---

## LLM 프로바이더

Anthropic, OpenAI, Google, Groq, Mistral, Cohere

## 사용 가능한 모델

| 프로바이더 | 모델 |
|------------|------|
| Anthropic | Claude 4 Opus, Claude 4 Sonnet, Claude 4 Haiku |
| OpenAI | GPT-4o, GPT-4o Mini |
| Google | Gemini 2.0 Flash, Gemini 2.0 Pro |
| Groq | Llama 3.3 70B, Mixtral 8x7B |
| Mistral | Mistral Large, Mistral Medium |
| Cohere | Command R+, Command R |

---

## 관련 파일 (기능 외부)

| 파일 | 용도 |
|------|------|
| `src/main/index.ts` | 설정 작업용 IPC 핸들러 |
| `src/preload/index.ts` | IPC 브릿지 |
| `src/shared/types.ts` | AppSettings 타입 |
| `src/main/maek/maekManager.ts` | `.maek` 폴더 초기화 |
