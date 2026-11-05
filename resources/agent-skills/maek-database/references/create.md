# create: make a new database

Read `manifest.md` first.

## 1. Decide the shape

- **Folder**: a new folder under the workspace root or under a folder the user names, never the workspace root itself. If the folder already holds notes, stop and use `convert.md` instead. Never put a manifest into a folder that has one already: use `edit.md`.
- **Name**: what the user would call it ("Projects", "Reading list").
- **Columns**: three to six that the user will really fill in. Prefer `select` for anything with a small fixed set of values (status, priority, stage), `date` or `date-range` for time, `multi-select` for tags, `text` for the rest.
- **Views**: always a `table`. Add a `kanban` when there is a `select` column to group by, a `calendar` when there is a `date` column, a `timeline` when there is a `date-range` column or a start and end.

Start from the closest template in `templates/` and adapt it:

| Template | For |
|---|---|
| `templates/project-tracker.maek-database.json` | tasks or projects with status, priority and a due date |
| `templates/reading-list.maek-database.json` | books or articles with status, author and rating |
| `templates/content-calendar.maek-database.json` | posts or episodes with stage, channels and a publish period |

## 2. Write the manifest

Copy the template to `<folder>/.maek-database.json` and change:

- `id`: a new UUID.
- `name`, the columns and the options to fit the request.
- `createdAt` and `updatedAt` on the manifest and on every view: the current time in milliseconds.
- View `id`s: any unique strings.
- Make sure every view's `groupColumnId` or `dateColumnId` is a column `id` that exists.

## 3. Create starter notes

Create three to five notes that look like real entries, not "Example 1". Each is `<Title>.md` in the folder with frontmatter that uses the column keys and the value shapes from `manifest.md`, followed by a short body. Ask the user for real entries when they gave any.

```
---
status: active
priority: high
due: 2026-11-10
---

What this is and the next step.
```

## 4. Check and hand over

1. Run `node scripts/check-manifest.mjs <folder>`.
2. Tell the user to **reopen the workspace** (or restart the app). The new folder then shows a "Database" badge in the file tree, and its views open from there.
3. List the files you created.
