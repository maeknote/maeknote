# Database Schema

Single source of truth for all database tables in maek-note.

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
| content | TEXT | NOT NULL | Message text content |
| model_id | TEXT | | Model used for this response |
| created_at | INTEGER | NOT NULL | Unix timestamp (ms) |

### Indexes
- `idx_messages_session` ON messages(session_id, created_at)

---

## Query Functions (`src/main/ai/db.ts`)

| Function | Description |
|----------|-------------|
| `createSession(db, modelId)` | Create a new chat session |
| `getSessions(db)` | Get all sessions ordered by `updated_at` DESC |
| `deleteSession(db, sessionId)` | Delete a session and cascade messages |
| `updateSessionTitle(db, sessionId, title)` | Update session title |
| `addMessage(db, sessionId, role, content, modelId)` | Insert a message into a session |
| `getMessages(db, sessionId)` | Get messages for a session ordered by `created_at` ASC |
| `getAllMessages(db, limit)` | Get all messages across sessions ordered by `created_at` DESC |
| `getTableNames(db)` | List all user tables (excludes `sqlite_*` internal tables) |
| `getTableRows(db, tableName, limit)` | Generic table introspection: returns columns, rows, and total count |

The last two functions (`getTableNames`, `getTableRows`) are used by the dev dashboard for SQLite introspection. `getTableRows` validates the table name exists before querying to prevent SQL injection.
