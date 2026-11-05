# Maek database manifest

The manifest is `<database folder>/.maek-database.json`. It is plain JSON, version 1.

The one exception is the workspace root (the folder that holds `.maek/`). A manifest there has the same format but belongs to "All notes", which the app creates and rewrites itself: it lists every note in the workspace, keeps a single table view and adds a column for every frontmatter key. Leave it alone.

```json
{
  "version": 1,
  "type": "database",
  "id": "6f0c1b9e-2d4a-4c55-9a52-0b1d3a4f7e10",
  "name": "Projects",
  "schema": [
    { "id": "status", "name": "status", "type": "select", "order": 0, "options": ["todo", "active", "done"] },
    { "id": "due", "name": "due", "type": "date", "order": 1 }
  ],
  "views": [
    { "id": "v-table", "name": "Table", "type": "table", "config": {}, "createdAt": 1730000000000, "updatedAt": 1730000000000 },
    { "id": "v-board", "name": "Board", "type": "kanban", "config": { "groupColumnId": "status" }, "createdAt": 1730000000000, "updatedAt": 1730000000000 }
  ],
  "activeViewId": "v-table",
  "createdAt": 1730000000000,
  "updatedAt": 1730000000000
}
```

## Fields

| Field | Rule |
|---|---|
| `version` | `1` |
| `type` | `"database"` |
| `id` | Non-empty string, unique per workspace. Use a UUID (`node -e "console.log(crypto.randomUUID())"` or `uuidgen`). If two databases share an id the app assigns a new one |
| `name` | Non-empty string shown in the app |
| `schema` | Array of columns (below). May be empty |
| `views` | Array with **at least one** view (below) |
| `activeViewId` | The `id` of one of the views |
| `createdAt`, `updatedAt` | Numbers, milliseconds since the epoch (`node -e "console.log(Date.now())"` or `date +%s000`). Set `updatedAt` when you change the manifest |

## Columns

| Field | Rule |
|---|---|
| `id` | Non-empty string. Stable: it survives renames and views point at it. A lowercase slug of the name is fine (`due-date`) |
| `name` | Non-empty string. **This is the frontmatter key** the column reads and writes |
| `type` | One of `text`, `number`, `boolean`, `date`, `date-range`, `select`, `multi-select`, `list` |
| `order` | Number. Columns are shown in ascending order |
| `options` | Only for `select` and `multi-select`: array of strings |

The row title is **not a column**. It is the note's file name without `.md`.

### How each type is stored in a note's frontmatter

| Type | Frontmatter |
|---|---|
| `text` | `owner: Mina` |
| `number` | `rating: 4` |
| `boolean` | `done: true` |
| `date` | `due: 2026-11-10` (`YYYY-MM-DD`) |
| `date-range` | a mapping: `period:` with `start: 2026-11-10` and `end: 2026-11-14` indented under it |
| `select` | `status: active` (one of `options`) |
| `multi-select` | a YAML list of strings, each one of `options` |
| `list` | a YAML list of strings, free-form |

A note without the key shows an empty cell. Leave keys out instead of writing empty values, except when you create a new note and want every column visible.

## Views

| Field | Rule |
|---|---|
| `id` | Non-empty string, unique among the views |
| `name` | Non-empty string shown on the tab |
| `type` | `table`, `kanban`, `calendar` or `timeline` |
| `config` | An object. `{}` is valid for every type |
| `createdAt`, `updatedAt` | Numbers (ms) |

| View | `config` you may write | Needs |
|---|---|---|
| `table` | `{}` | nothing |
| `kanban` | `{ "groupColumnId": "<select column id>" }` | a `select` column |
| `calendar` | `{ "dateColumnId": "<date or date-range column id>" }` | a `date` or `date-range` column |
| `timeline` | `{ "dateColumnId": "<date or date-range column id>", "zoom": "week" }` (`day`, `week` or `month`) | a `date` or `date-range` column |

Other keys the app may add (`sort`, `filter`, `columnOrder`, `cardFieldIds`, `laneColors`) belong to the user. Keep them untouched.

## Check before you finish

Run the bundled script from the skill folder:

```
node scripts/check-manifest.mjs <path to the database folder>
```

It applies the same rules the app applies and also checks that views point at columns of the right type. It prints `OK` or a list of problems and exits non-zero on a problem. It does not read the notes. If Node is not available, walk through the tables above by hand and say that you did.

The app ignores an invalid manifest silently, so a manifest that fails any rule above simply never shows up as a database.

## What the app does with it

- The app registers databases from manifests when the workspace is opened. A manifest written while the app is running is picked up after the workspace is reopened or the app is restarted.
- Opening a database makes the app rewrite the manifest: it adds `sort` and `filter` to the table view config and bumps `updatedAt`. Always re-read before you edit.
- Only direct `.md` children of the folder are rows.
