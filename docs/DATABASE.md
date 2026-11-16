# Database Schema

Single source of truth for all database tables in maeknote-app.

## Workspace Database (`.maek/database.sqlite`)

The database feature keeps a per-workspace SQLite index of rows, schema, and
view config. It is managed by `src/main/maek/databaseDb.ts`; see
[docs/features/database.md](./features/database.md) for the tables and the
disk ↔ SQLite sync rules. `database_rows.file_hash` is an additive `TEXT NOT NULL DEFAULT ''` column containing the observed SHA-256 file hash; it is populated during reconciliation and used to reject stale row commands.

### Backlink index tables

Managed by `src/main/backlinks/backlinkIndex.ts`
([docs/features/backlinks.md](./features/backlinks.md)). A cache rebuilt from note
bodies; safe to drop.

| Table | Columns | Notes |
|---|---|---|
| `link_sources` | `path` (PK), `mtime_ms`, `size`, `hash` | One row per indexed note; mtime + size skip unchanged notes on open |
| `links` | `source_path`, `target_path`, `line`, `text`, `embed` | One row per link; indexed by `target_path` (backlinks) and `source_path` (reindex) |

Paths are workspace-relative, forward slashes, NFC.

## Removed: Chat Database (`chat.db`)

The AI chat panel stored sessions and messages in `{userData}/chat.db`. Chat was
removed, and the app no longer opens or migrates this file. An existing
`chat.db` is left on disk untouched; it is the user's data.


`database_rows.file_size INTEGER NOT NULL DEFAULT -1` stores observed file size.
Sync skips content reads when both persisted mtime and size match. Legacy rows
are read once to populate the size. Chunk transactions retain completed work if
a later chunk fails; missing rows are removed only after the entire scan succeeds.
