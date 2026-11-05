---
name: maek-database
description: Edit, create or convert Maek Note databases, which are folders of Markdown notes shown as table, kanban, calendar and timeline views. Use it to change a database's rows, columns or views, to create a tracker or list, or to turn an existing folder of notes into a database.
metadata:
  skill-version: "1.0.0"
  display-name: "Databases"
  request-starter: "Use the /maek-database skill to"
  command-edit: "Change the rows, columns or views of an existing database"
  command-edit-ask: "Use the /maek-database skill to edit:"
  command-create: "Make a new database, such as a tracker or a reading list"
  command-create-ask: "Use the /maek-database skill to create:"
  command-convert: "Turn a folder of notes into a database"
  command-convert-ask: "Use the /maek-database skill to convert:"
---

# Maek Database

A Maek Note database is a **folder of `.md` notes with YAML frontmatter** plus a manifest, `.maek-database.json`, that says which frontmatter keys are columns and which views to show. The files are the source of truth. Edit files directly; do not look for app internals and never touch `.maek/`.

## Pick the task

The word after the skill name is a hint (`maek-database convert`). If it is missing, decide from the request.

| Task | Use when | Procedure |
|---|---|---|
| `edit` | Changing the rows, columns or views of an existing database | `references/edit.md` |
| `create` | Making a new database, such as a tracker or a list | `references/create.md` |
| `convert` | Turning an existing folder of notes into a database | `references/convert.md` |

Read `references/manifest.md` first, whatever the task. It has the manifest format, the value shapes and the check script.

## Rules for every task

1. Know the folder. Paths are relative to the workspace root. If it is unclear which folder is meant, ask. The workspace root itself (the folder that holds `.maek/`) is never a database folder: a `.maek-database.json` there is the app's own "All notes" index of every note. Do not edit it or create one there. If the user asks to change All notes, say that the app manages it.
2. Never overwrite a value the user wrote. Add missing keys only. Keep key order, comments, line endings and the note body exactly as they are.
3. Rows are the **direct** `.md` children of the database folder. Nested folders are not rows. Never move, copy, rename or delete notes unless the user asks for that exact change.
4. The app reads a manifest only when the workspace is opened, and it ignores an invalid one without any message. So: write the manifest, run `scripts/check-manifest.mjs`, and tell the user to **reopen the workspace** (or restart the app) to see the change. Do not say the database is ready before that.
5. The app rewrites the manifest when it opens a database (it adds view settings and `updatedAt`). Re-read the file right before every edit.
6. Do not author `sort`, `filter`, `columnOrder`, `cardFieldIds` or `laneColors`. Users set them in the app. Keep them as they are when you edit something else.
7. `convert` changes many files. Show a preview and wait for a clear yes before writing anything.
8. Finish with a short report: which files changed, what the user must do (reopen the workspace), and anything you could not verify. If you could not run the check script, say so.
