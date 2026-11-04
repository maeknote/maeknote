# edit: change an existing database

Read `manifest.md` first. Then re-read the database's `.maek-database.json` and the notes you will touch. The app may have rewritten the manifest since you last saw it.

## Rows

| Change | How |
|---|---|
| Change a value | Edit only that key in the note's frontmatter. Keep every other key, the key order, the comments and the body. Write values in the shapes from `manifest.md` |
| Add a row | Create `<Title>.md` in the database folder. The file name is the title: avoid `\ / : * ? " < > |`, and pick a name that does not exist yet. Put the column keys you have values for in the frontmatter |
| Delete a row | Only when the user asked for it. Deleting the file deletes the row |
| Rename a row | Only when the user asked for it. It renames the file, so links to it elsewhere may break |

When a note uses a select value that is not in the column's `options`, add that option to the manifest so it is a valid choice.

## Columns

| Change | How |
|---|---|
| Add a column | Append to `schema` with a new unique `id` (never reuse an old one) and the next `order`. For a select, list the `options`. Notes are not changed unless the user wants the key backfilled |
| Rename a column | Change `name` **and** rename the frontmatter key in every direct note that has it. If you only change `name`, the old values disappear from the view. Keep the `id` |
| Delete a column | Remove it from `schema` and remove any view `groupColumnId` or `dateColumnId` that points at it. Leave the keys in the notes unless the user asks to strip them: they are the user's data |
| Change a type | Convert the existing values in the notes to the new shape. For `select`, make sure `options` has every value in use |
| Reorder columns | Change `order` numbers |
| Edit select options | Add or rename options in `options`. If you rename or remove one, update the notes that use it |

## Views

| Change | How |
|---|---|
| Add a view | Append to `views` with a unique `id`, a `name`, a `type` and a config that meets the needs in `manifest.md` (`kanban` needs a `select` column, `calendar` and `timeline` need a date column) |
| Remove a view | Keep at least one. If it was `activeViewId`, point that at another view |
| Rename a view | Change `name` |

Do not set `sort`, `filter`, `columnOrder`, `cardFieldIds` or `laneColors`.

## Write the manifest

1. Read the file again right now.
2. Change the parsed JSON, keep every field you did not intend to change (including keys you do not know), and set `updatedAt` on the manifest and on each view you changed.
3. Write it with 2-space indentation and a trailing newline.
4. Run `node scripts/check-manifest.mjs <folder>` and fix what it reports.
5. Tell the user to reopen the workspace to see schema or view changes. Edits to note files are normally picked up by the app's file watcher.
