# Maek Note

A local-first desktop app for the files that people and coding agents work on together: Markdown notes,
databases over folders of notes, spreadsheets, documents, and HTML tools that save back to the
workspace. Electron, React 19, TypeScript, Zustand, Tailwind CSS, Tiptap.

This file is the map for coding agents, and for people. `CLAUDE.md` is a link to it.

## Where things are

| Path                          | Contents                                                                                           |
| ----------------------------- | -------------------------------------------------------------------------------------------------- |
| `src/main/`                   | Main process: files, indexes, permissions, windows, updates                                        |
| `src/preload/`                | `window.api`, the only way the renderer reaches the main process                                   |
| `src/renderer/features/`      | The interface, one folder per feature                                                              |
| `src/renderer/shared/`        | Components, hooks and design tokens used by several features                                       |
| `src/shared/`                 | Code and types that both processes use. No Electron imports                                        |
| `src/slides-kit/`             | Slide renderer that `maek-slides` pages load. Built into `resources/agent-skills/maek-slides/kit/` |
| `resources/agent-skills/`     | Skills that teach coding agents to build pages and databases for Maek Note                         |
| `resources/onboarding-guide/` | Notes copied into the first workspace                                                              |
| `tests/`                      | Unit tests and window tests ([tests/README.md](./tests/README.md))                                 |
| `docs/`                       | Features, design decisions, guides                                                                 |

[ARCHITECTURE.md](./ARCHITECTURE.md) explains the processes, the data and the main flows.

| Start reading at                                      | For                                                                 |
| ----------------------------------------------------- | ------------------------------------------------------------------- |
| `src/main/index.ts`                                   | Startup and shutdown order                                          |
| `src/main/ipc/`, `src/shared/types/`                  | Requests of one feature, and their types, in files of the same name |
| `src/main/security/appSecurity.ts`                    | The gate every request passes                                       |
| `src/main/fs/safeWrite.ts`                            | How a file is saved without losing someone else's change            |
| `src/main/preview/customPages/host.ts`                | HTML pages and their save API                                       |
| `src/main/maek/databaseSync.ts`                       | Keeping the database index in step with the disk                    |
| `src/renderer/features/editor/stores/tabStore.ts`     | Open tabs and panes                                                 |
| `src/renderer/features/editor/extensions/markdown.ts` | Markdown in, Markdown out                                           |

## Commands

```bash
npm install             # Node 22.12 or newer
npm run dev             # the app, with hot reload
npm run typecheck
npm run lint
npm run format
npm test                # unit tests; one file: node --test tests/unit/<name>.test.mjs
npm run test:ui         # window tests; some of them: npm run test:ui -- <name>
npm run build:mac       # unsigned app in dist/ (also build:win, build:linux)
npm run build:slides-kit   # after changing src/slides-kit or a file it imports
npm run skills:link     # link the bundled skills into ~/.claude/skills and ~/.agents/skills
```

Before a change is done, `npm run typecheck`, `npm run lint` and `npm test` pass. Run the window tests of
the feature you touched.

## Rules

- **The file is the source of truth.** Saves go through `safeWrite`, which refuses to overwrite a version
  the app has not seen. Never write to a workspace file directly.
- **A path from the renderer is a request, not permission.** Every new channel needs a policy in
  `src/main/security/ipcPolicy.ts`.
- **Data in the app, views by skills.** The app owns editing data and its contract (file formats,
  indexes, the page API). A new kind of view becomes a skill, not a native view.
  See [core beliefs](./docs/design-docs/core-beliefs.md).
- **Interface text, error messages and code comments are in English.**
- **Reuse before you build.** Check `src/renderer/shared/components/index.ts` for a component,
  [docs/DESIGN.md](./docs/DESIGN.md) for tokens and patterns, and
  `src/renderer/shared/design/css/effects.css` for effects.
- **Tests check behavior**, not source text. A fix comes with a test that fails without it.
- **Update the feature's document** in `docs/features/` in the same change.
- Do not rename `name`, `productName`, `appId` or `executableName`, or the settings file
  `maeknote-app-config.json`. Installed apps would lose their settings or their updates.

[docs/FRONTEND.md](./docs/FRONTEND.md) has the conventions of the renderer and the steps to add an IPC
request.

## Documents

| Topic                           | Document                                                                                                                                 |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Editor, tabs, splits, previews  | [features/editor.md](./docs/features/editor.md)                                                                                          |
| File tree, workspaces, watching | [features/explorer.md](./docs/features/explorer.md)                                                                                      |
| Databases                       | [features/database.md](./docs/features/database.md), [DATABASE.md](./docs/DATABASE.md)                                                   |
| CSV editing                     | [features/spreadsheet.md](./docs/features/spreadsheet.md)                                                                                |
| HTML pages                      | [features/html-preview.md](./docs/features/html-preview.md), [design-docs/html-page-runtime.md](./docs/design-docs/html-page-runtime.md) |
| Links between notes             | [features/backlinks.md](./docs/features/backlinks.md)                                                                                    |
| Search                          | [features/search.md](./docs/features/search.md)                                                                                          |
| Settings and skills             | [features/settings.md](./docs/features/settings.md)                                                                                      |
| First start                     | [features/onboarding.md](./docs/features/onboarding.md)                                                                                  |
| Updates and releases            | [features/updater.md](./docs/features/updater.md), [RELEASE.md](./docs/RELEASE.md)                                                       |
| Component gallery (development) | [features/design-studio.md](./docs/features/design-studio.md)                                                                            |
| File access rules               | [design-docs/renderer-file-authority.md](./docs/design-docs/renderer-file-authority.md)                                                  |
| Libraries                       | [references/tiptap.md](./docs/references/tiptap.md), [references/react-arborist.md](./docs/references/react-arborist.md)                 |

## Commits

`<type>(<scope>): <subject>`, in lowercase imperative English, 72 characters at most, no period. The scope
is optional.

`feat` new capability · `enhance` improvement of an existing one · `fix` · `refactor` · `style` looks only ·
`docs` · `chore` maintenance and dependencies · `build` packaging

Details: [docs/COMMIT_CONVENTION.md](./docs/COMMIT_CONVENTION.md).

## Versions

Increase only the patch number, on the release line named in [docs/RELEASE.md](./docs/RELEASE.md), unless
the maintainer asks for something else. The size of a feature does not decide it.

## Licensing

The app is AGPL-3.0-or-later. `resources/agent-skills/`, `src/slides-kit/` and files marked
`SPDX-License-Identifier: MIT` are MIT. When the slides kit starts importing another app file, mark that
file MIT. Keep the license header of ported code. The build fails when a bundled package has a license
that is not on the list in `scripts/third-party-notices.mjs`.
