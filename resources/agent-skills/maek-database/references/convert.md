# convert: turn an existing folder into a database

This changes many notes. Do not write anything until the user has seen the preview and said yes. Read `manifest.md` first.

## 1. Scope

- Confirm the folder. If it is the workspace root, stop: the root cannot be a database (the app uses it for "All notes"), so offer a subfolder instead. If it already has a `.maek-database.json`, use `edit.md`.
- List its **direct** `.md` files and give the count. Say that nested folders are not rows and are left alone. Do not move, copy or rename any note.
- If the user wants notes from several folders in one database, say that a database holds one folder, and offer to convert the folder that holds most of them. Moving notes breaks their relative links, so do not move them unless the user asks for that exact change.

## 2. Read the notes

Read the frontmatter of every direct note (or a sample of fifty when there are hundreds, and say so). Count which keys appear and what values they hold.

## 3. Propose columns

Start from the keys that appear in at least a third of the notes, plus any key the user names. For each one choose a type from the values:

| Values look like | Type |
|---|---|
| `true` / `false` | `boolean` |
| numbers | `number` |
| `YYYY-MM-DD` | `date` |
| a mapping with `start` and `end` dates | `date-range` |
| a few repeated strings (at most eight distinct) | `select`, with those strings as `options` |
| lists of strings with a small shared vocabulary | `multi-select` |
| other lists | `list` |
| anything else | `text` |

Ask before you invent columns that no note has. If the user wants a `status`, `due` or similar added, record it as a new column and add the key to the notes (step 4).

## 4. Show the preview and wait

Show the user, in one message:

1. The columns: name, type and options.
2. The views you will create: a `table`, a `kanban` only if there is a `select` column, a `calendar` or `timeline` only if there is a date column.
3. The note changes, by kind: how many notes get a new frontmatter block (notes that have none), how many get extra keys, and how many are untouched. Show two or three real examples of the exact lines that will be added.
4. What will **not** change: existing values, the note bodies, file names and folders.

Suggest a backup first when the folder is not in a clean git repository (copy the folder, or commit). Then ask for a clear yes. Anything short of a yes means stop.

## 5. Apply

1. For each note that needs it, add only the missing keys to the frontmatter. A note without frontmatter gets a new block at the top. Keep existing values, key order, comments, the body, line endings and a leading BOM exactly.
2. Write `<folder>/.maek-database.json` as in `create.md`: a new UUID, the columns, the views, timestamps in milliseconds.
3. Run `node scripts/check-manifest.mjs <folder>` and fix what it reports.

## 6. Verify and report

- Check that only frontmatter changed: with git, `git diff` shows changes only between the `---` fences; without git, compare the body text of a few notes with what you read.
- Tell the user to **reopen the workspace** (or restart the app) so the folder shows a "Database" badge.
- Report: the number of notes changed, the columns created, anything skipped (for example a note with broken frontmatter that you left alone), and anything you could not verify.
