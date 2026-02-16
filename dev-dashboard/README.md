# Dev Dashboard — Raw Data Inspector

Development-only dashboard for inspecting raw application data.

## Usage

Click the **Bug** icon in the Explorer footer (next to the Design Dashboard palette icon) to open the Dev Dashboard.

- **Tabs**: Switch between **Config** and **SQLite** tabs in the header
- **Refresh**: Click the Refresh button to reload data for the active tab
- **Escape**: Press Escape to close the dashboard

## Tabs

### Config (Electron Store)

Displays all data persisted in `electron-store`:

| Key | API Method | Description |
|-----|-----------|-------------|
| `lastWorkspacePath` | `window.api.getLastWorkspace()` | Last opened workspace path |
| `apiKeys` | `window.api.getApiKeys()` | LLM provider API keys (raw) |
| `appSettings` | `window.api.getAppSettings()` | Application settings |
| `maekWorkspaces` | `window.api.getWorkspaces()` | Registered workspace list |

### SQLite

Raw table view of the SQLite database used for AI chat persistence.

**Tables**: `sessions`, `messages`

| API Method | Description |
|-----------|-------------|
| `window.api.chatGetSessions()` | Fetch all sessions |
| `window.api.chatGetAllMessages(limit)` | Fetch latest N messages across all sessions |
| `window.api.chatGetMessages(sessionId)` | Fetch messages for a specific session |
| `window.api.sqliteGetTables()` | List all table names in the DB |
| `window.api.sqliteGetTableRows(name, limit)` | Fetch rows from any table generically |

**Features**:
- `sessions` and `messages` tables rendered with typed columns
- By default shows latest 100 messages; click a session row to filter by session
- Any additional tables added to the DB are **auto-discovered** and rendered below
- Generic tables use `sqlite_master` introspection — no code changes needed for new schemas
- All tables limited to 100 rows (latest first) to keep the dashboard fast

## File Structure

```
dev-dashboard/
├── DevDashboard.tsx              # Main dashboard component with tab system
├── store.ts                      # Zustand store (isOpen, activeTab)
├── index.ts                      # Barrel exports
├── components/
│   ├── JsonBlock.tsx             # Collapsible JSON viewer
│   └── TabBar.tsx                # Reusable tab bar component
├── sections/
│   ├── ElectronStoreSection.tsx  # Config tab content
│   └── SqliteSection.tsx         # SQLite tab content
└── README.md
```

## Adding Other Data Sources

1. Create a new section component in `sections/`
2. Add a new tab ID to `DevDashboardTab` type in `store.ts`
3. Add data fetching logic in `DevDashboard.tsx`
4. Add the tab entry to the `tabs` array and conditional rendering
