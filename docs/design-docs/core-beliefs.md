# Core Beliefs

> Operating principles for the people and AI agents who work on Maek Note

---

## 1. The File Is the Source of Truth

- Notes are plain Markdown with YAML frontmatter, in a folder the user chose
- Anything the app adds (indexes, tabs, backups) lives in `.maek/` and can be deleted without losing a note
- Files change outside the app all the time: an agent, an editor or a sync client writes them. The app
  notices, and it never overwrites a change it has not seen

---

## 2. Local First

- Everything runs on the user's machine. The app sends no note, file name or usage data anywhere
- The only network access is the update check of official builds and links the user opens
- Logs stay on the device and never contain note contents

---

## 3. Data in the App, Views by Skills

**The app owns editing the user's data and the contract around it: file formats, indexes, the page API. New ways to view that data are built by agents, as skills. The set of native views does not grow.**

| Native (app)                                                                                                                        | Skills (`resources/agent-skills/`)                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Note editor, databases and their four views (table, kanban, calendar, timeline), All notes, backlinks, the link index, the page API | Link graph (`maek-graph`), note queries (`maek-dataview`), slides (`maek-slides`), dashboards and tools (`maek-html`) |

- A request for a new view (a graph, a board of a different shape, a dashboard) becomes a skill or a
  skill template, not a new native view type.
- When a skill needs data it cannot reach, extend the contract (a page API endpoint, an index), not the
  app's screens.
- Existing native views stay. They edit data (drag to change a status or a date), and their settings
  live in the database manifest.

---

## 4. The Shell Decides, the Face Presents

- **Main process**: file access, indexes, permissions. It checks every request itself
- **Renderer**: the interface. It has no Node access and reaches files only through typed IPC
- Code from a workspace (HTML pages) runs in a sandbox and never in the main process

---

## 5. Read Before You Write

- Read the files next to the one you change, and match their style
- Check whether a shared component or helper already does it
- Write down decisions that should outlive the session, in the document of the feature

---

## 6. Types and Tests Carry the Contract

- IPC requests and results are typed in `src/shared/types/`; `window.api` is derived from its
  implementation
- No `any` where a real type exists
- A fix comes with a test that fails without it, and tests check behavior, not source text

---

## 7. Documentation

1. **`README.md`**: what the app is and how to run it
2. **`AGENTS.md`**: map of the repository, for people and agents
3. **`ARCHITECTURE.md`**: processes, data and the main flows
4. **`docs/features/`**: how each feature works. Update it in the same change as the code
