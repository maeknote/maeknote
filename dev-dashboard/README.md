# Dev Dashboard — Raw Data Inspector

Development-only dashboard for inspecting raw application data.

## Usage

Click the **Bug** icon in the Explorer footer (next to the Design Dashboard palette icon) to open the Dev Dashboard.

- **Refresh**: Click the Refresh button to reload all data from Electron Store
- **Escape**: Press Escape to close the dashboard

## Sections

### Electron Store

Displays all data persisted in `electron-store`:

| Key | API Method | Description |
|-----|-----------|-------------|
| `lastWorkspacePath` | `window.api.getLastWorkspace()` | Last opened workspace path |
| `apiKeys` | `window.api.getApiKeys()` | LLM provider API keys (raw) |
| `appSettings` | `window.api.getAppSettings()` | Application settings |
| `maekWorkspaces` | `window.api.getWorkspaces()` | Registered workspace list |

### SQLite (Coming Soon)

Placeholder for future SQLite database inspector.

## Extending: Adding SQLite Inspector

SQLite 도입 후 `sections/SqliteSection.tsx`를 아래 순서로 확장한다.

### 1. IPC 채널 추가

```
src/shared/constants.ts   — 채널 이름 정의 (e.g. DB_QUERY, DB_LIST_TABLES)
src/shared/types.ts       — 요청/응답 타입 정의
src/preload/index.ts      — bridge 함수 노출
src/preload/index.d.ts    — MaekAPI 인터페이스에 타입 추가
src/main/index.ts         — ipcMain.handle 핸들러 구현
```

### 2. SqliteSection 구현

```tsx
// dev-dashboard/sections/SqliteSection.tsx
// 1. window.api.dbListTables() 등으로 테이블 목록 조회
// 2. 선택한 테이블의 row를 window.api.dbQuery() 로 가져와 JsonBlock 으로 표시
// 3. 간단한 raw SQL 입력 필드 (optional)
```

### 3. DevDashboard에 이미 마운트되어 있음

`SqliteSection`은 이미 `DevDashboard.tsx`에 렌더링되므로 컴포넌트 내부만 수정하면 된다.

## Adding Other Data Sources

1. `sections/` 에 새 섹션 컴포넌트 생성
2. `DevDashboard.tsx`에 import 후 렌더링
3. 기존 `window.api` 메서드가 있으면 그대로 사용, 없으면 위 IPC 패턴으로 추가
