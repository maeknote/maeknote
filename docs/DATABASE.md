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
