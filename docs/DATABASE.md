# Database Schema

Each workspace has one SQLite file, `.maek/database.sqlite`. It is an index: the notes and the
`.maek-database.json` of each database folder are the source of truth, and the app rebuilds the index
from them.

## Databases

Tables, columns and the sync rules between disk and index are in
[features/database.md](./features/database.md). The code is `src/main/maek/databaseDb.ts`. Two columns
of `database_rows` decide whether a file is read again:

| Column      | Definition                    | Use                                                                                       |
| ----------- | ----------------------------- | ----------------------------------------------------------------------------------------- |
| `file_hash` | `TEXT NOT NULL DEFAULT ''`    | SHA-256 of the file as last read. An edit based on another version is refused             |
| `file_size` | `INTEGER NOT NULL DEFAULT -1` | A file whose time and size both match is not read. Older rows are read once to fill it in |

Sync commits in chunks, so finished work survives a failure in a later chunk. Rows of missing files are
removed only after the whole scan has succeeded.

## Links between notes

The code is `src/main/backlinks/backlinkIndex.ts`; the rules are in
[features/backlinks.md](./features/backlinks.md).

| Table          | Columns                                               | Notes                                                                                    |
| -------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `link_sources` | `path` (primary key), `mtime_ms`, `size`, `hash`      | One row per indexed note. Time and size skip unchanged notes when a workspace opens      |
| `links`        | `source_path`, `target_path`, `line`, `text`, `embed` | One row per link, indexed by `target_path` (backlinks) and by `source_path` (reindexing) |

Paths are relative to the workspace, with forward slashes, in Unicode NFC.

## Old chat database

Early versions had an AI chat that stored its messages in `chat.db`, in the app's profile folder. The app
no longer opens that file and does not delete it.
