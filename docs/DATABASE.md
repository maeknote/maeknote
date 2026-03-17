# Database Schema

Single source of truth for all database tables in maeknote-app.

## Chat Database (`chat.db`)

Location: `{userData}/chat.db` (e.g., ~/Library/Application Support/fe/chat.db)

### sessions
| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | TEXT | PRIMARY KEY | UUID |
| title | TEXT | NOT NULL, DEFAULT 'New Chat' | Session display name |
| model_id | TEXT | | Last used model ID |
| created_at | INTEGER | NOT NULL | Unix timestamp (ms) |
| updated_at | INTEGER | NOT NULL | Unix timestamp (ms) |

### messages
| Column | Type | Constraints | Description |
|--------|------|-------------|-------------|
| id | TEXT | PRIMARY KEY | UUID |
| session_id | TEXT | NOT NULL, FK → sessions.id ON DELETE CASCADE | Parent session |
| role | TEXT | NOT NULL, CHECK IN ('user','assistant','system') | Message role |
| content | TEXT | NOT NULL | User-visible message text |
| contexts_json | TEXT | NULL | JSON-serialized file/snippet contexts for user messages |
| model_id | TEXT | | Model used for this response |
| created_at | INTEGER | NOT NULL | Unix timestamp (ms) |

### Indexes
- `idx_messages_session` ON messages(session_id, created_at)

### Migration Note
- `contexts_json` is added with a runtime migration in `initDatabase()` using `PRAGMA table_info(messages)` + `ALTER TABLE ... ADD COLUMN`.
- Existing rows are kept as-is (`contexts_json = NULL`) with no backfill/parsing of legacy `content`.

---

## Query Functions (`src/main/ai/db.ts`)

| Function | Description |
|----------|-------------|
| `createSession(db, modelId)` | Create a new chat session |
| `getSessions(db)` | Get all sessions ordered by `updated_at` DESC |
| `deleteSession(db, sessionId)` | Delete a session and cascade messages |
| `updateSessionTitle(db, sessionId, title)` | Update session title |
| `addMessage(db, sessionId, role, content, modelId, fileContexts?)` | Insert a message into a session |
| `getMessages(db, sessionId)` | Get messages for a session ordered by `created_at` ASC |
| `getAllMessages(db, limit)` | Get all messages across sessions ordered by `created_at` DESC |
