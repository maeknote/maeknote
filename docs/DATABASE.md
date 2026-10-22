# Database Schema

Single source of truth for all database tables in maeknote-app.

## Workspace Database (`.maek/database.sqlite`)

The database feature keeps a per-workspace SQLite index of rows, schema, and
view config. It is managed by `src/main/maek/databaseDb.ts`; see
[docs/features/database.md](./features/database.md) for the tables and the
disk ↔ SQLite sync rules. `database_rows.file_hash` is an additive `TEXT NOT NULL DEFAULT ''` column containing the observed SHA-256 file hash; it is populated during reconciliation and used to reject stale row commands.

## Removed: Chat Database (`chat.db`)

The AI chat panel stored sessions and messages in `{userData}/chat.db`. Chat was
removed, and the app no longer opens or migrates this file. An existing
`chat.db` is left on disk untouched; it is the user's data.
