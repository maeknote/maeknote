# Settings Feature

> Settings modal for application configuration

Access via the gear icon at the bottom of the Explorer sidebar.

---

## Structure

```
features/settings/
├── components/
│   ├── SettingsModal.tsx      # Radix Dialog, min(760px,92vw) × min(560px,80vh), focus trap
│   ├── SettingsSidebar.tsx    # Left sidebar navigation (3 pages)
│   ├── GeneralPage.tsx        # Appearance, editor, keybindings
│   ├── WorkspacePage.tsx      # Workspace folders + hidden files section
│   ├── HiddenFilesSection.tsx # Show all switch and per-item hidden entry switches
│   └── AboutPage.tsx          # App info and links
├── hooks/
│   └── useInitializeSettings.ts # Load settings on app start
├── stores/
│   └── settingsStore.ts       # Modal state, app settings, workspaces (Zustand)
├── types.ts                   # SettingsPage, ProviderConfig, AppSettings, KeyColor
└── index.ts                   # Public API
```

---

## Modal Behavior

- Size adapts to the window: `min(760px, 92vw)` × `min(560px, 80vh)`, centered. The sidebar is `min(200px, 30%)` wide; page content scrolls inside the right panel.
- Radix Dialog traps focus, closes on Escape, outside click, or the close button, and returns focus to the element that opened it. The page title is the dialog name; a screen-reader description is included.
- The Font dropdown (`FloatingMenu`) works inside the modal. Escape with the dropdown open closes only the dropdown.
- Theme and key color apply immediately and persist through `window.api.setAppSettings` (electron-store `appSettings.theme` / `appSettings.keyColor`). Swatches expose `aria-pressed` and their label via the global tooltip.

## Pages

| Page | Description |
|------|-------------|
| General | Appearance (theme as System/Light/Dark icon cards, key color as round swatches), editor settings (font, size, spacing), keybinding reference |
| Workspace | Workspace folder management (.maek); hidden files of the open workspace (show all, or pick items from the list) |
| Skills | Bundled agent skills: one card per skill with tool selection and install, copy as prompt, and view source (see below) |
| About | App version, website/GitHub links |

### Skills

Maek Note ships agent skills (`resources/agent-skills/<skillId>/`): `maek-html` (HTML tools on the page API) and
`maek-database` (edit, create or convert databases through their `.maek-database.json` manifest), and
`maek-dataview` (pages that query note frontmatter across the workspace, with a notes browser template). The Skills page shows **one card per skill**, grouped
by where the user works rather than by mechanism:

| Part | Purpose |
|------|---------|
| Header | Name, version, install summary ("Not installed", "Installed · 3 agents", "Update available"), fold chevron, **View source** icon. Cards start open when the page lists 1-2 skills and folded when it lists more |
| **In a coding agent** | Tick the tools you use (Claude Code, Codex, Cursor, GitHub Copilot, Antigravity, OpenCode) and press **Install for N agents**. Detected tools that lack the skill start ticked. The card shows the folders it will write to, the fewest that cover the ticked tools |
| **Then ask** | One row per request phrase, all in the same format: the exact phrase that is copied, a one-line note under it, and a copy icon on the right ("Use the /maek-html skill to build the following:" with "For example: a habit tracker with a weekly view"). A skill with subcommands has one row per command ("Use the /maek-database skill to convert:" with the command's description). The icon puts the phrase on the clipboard with a trailing space; the user pastes it into the agent and writes the request after the colon. Every phrase ends with a colon. There is no input field |

- A skill needs `name` (equal to its folder), `description` and `metadata.skill-version`. `metadata.maek-page-api` is
  optional and only set by skills built on the page API.
- Card text comes from the `SKILL.md` frontmatter: `metadata.display-name` and
  `metadata.request-starter` (the phrase; falls back to "Use the /<id> skill:") and
  `metadata.request-hint` (an example of how to finish it, shown under the phrase of a skill
  without subcommands).
- Phrases name the skill with a slash (`/maek-database`) so the agent activates it when the phrase
  is pasted. Claude Code runs skills as `/<name>`; Codex uses `$<name>`, and other agents match the
  skill by name and description (not verified for every agent).
- Subcommands are declared as one-level metadata, because the frontmatter reader has no nesting:
  `command-<name>` is the row description and `command-<name>-ask` the phrase to copy (it falls
  back to "<request-starter> <name>:"; the note under the phrase is `command-<name>`). Names are lowercase letters and digits. Order follows the file.
- **View source**: a read-only dialog with every file of the skill, starting with the original
  `SKILL.md`, and a copy button per file.
- Naming rule: a button's label says what it copies. A "request" starts a task with the skill.
  There is no chat-app "Copy instructions" button any more; chat apps are not a supported target.

Folders and the tools that read them:

| Folder | Used by |
|--------|---------|
| `~/.claude/skills` | Claude Code, Cursor, GitHub Copilot |
| `~/.agents/skills` | Codex, Cursor, GitHub Copilot |
| `~/.gemini/config/skills` | Antigravity |
| `~/.config/opencode/skills` | OpenCode |

- Files are copied only when the user presses Install; nothing is written on startup or after an app
  update.
- Each installed skill folder carries `.maek-managed.json` (version and file hashes). Per-tool states:
  not installed, installed, update available, edited by you, existing copy (not from Maek Note).
- Replacing an edited or existing folder asks first and backs it up to
  `<userData>/agent-skill-backups/<folder>/<timestamp>/`. A symlink (from `npm run skills:link`) is
  never backed up; replacing it removes only the link.
- Removing a skill deletes the folder the tool reads from; the confirm dialog names every tool that
  reads it.
- Installs are atomic: copy to a temp folder, then swap.
- Claude Code reads only `~/.claude/skills` and Codex only `~/.agents/skills`, so installing for both
  puts the skill in both folders that Cursor and Copilot read. The page shows a note for that.
- Skill `name` must equal its folder name; the bundle reader rejects anything else.

Code: `src/shared/agentSkills.ts` (tools, folder planning), `src/main/agentSkills/` (`bundle.ts`,
`targets.ts`, `skillInstaller.ts`, `ipc.ts`), `SkillsPage.tsx`, `SkillCard.tsx`,
`SkillSourceDialog.tsx`. Tests: `npm run test:agent-skills`. Plan:
[html-agent-skill-integration.md](../exec-plans/active/html-agent-skill-integration.md).

### Keybinding Reference

General shows a read-only shortcut reference; there is no customization button.
The reference follows `useGlobalShortcuts`, `useExplorerShortcuts`, and the
editor's configured Tiptap extensions. Find is available in notes and PDFs.
Only the left sidebar has a toggle shortcut (`⌘ [`). File duplication and
file-operation undo/redo require focus in the Explorer tree; Explorer file
shortcuts do not apply while editing text or using a dialog.

### Removed: Intelligence Page and AI Chat

The Intelligence page (API keys, model toggles, default model, smoke tests) was
removed together with AI chat and the terminal.

- API keys saved by older versions stay in the electron-store file untouched.
  The app no longer reads or writes them.
- `defaultModel`, `enabledModels`, `layout.isRightCollapsed`, and
  `layout.rightWidth` in older settings files are ignored.

---

## State

### App Settings (Persisted via electron-store)

| Setting | Description |
|---------|-------------|
| `theme` | Light/Dark/System |
| `keyColor` | Accent color: red, blue, green, purple, orange, pink |
| `editor.fontFamily` | Editor font (coming soon) |
| `editor.fontSize` | Editor body font size (10–20px, 0.1 step). New installs default to 16px; installs whose config file predates this default keep 14px |
| `editor.lineSpacing` | Editor line height (1.0–2.0). New installs default to 1.6; older installs keep 1.5 |
| `editor.lineSpacing` | Editor line height (coming soon) |
| `layout.isLeftCollapsed` | Sidebar collapse state |
| `layout.leftWidth` | Sidebar width in px (default 300) |

### Workspace Management

The settings feature manages the registered workspace list shared with Explorer:
- Workspaces are registered in `electron-store`
- Each workspace has a `.maek/config.json` with metadata
- Explorer first-launch setup also writes into the same workspace registry
- Workspace list is shown in Explorer folder selector
- Display labels are normalized from `basename(workspace.path)` when rendered, so UI labels stay in
  sync with the current folder name even if stored metadata is stale

---

## IPC Channels

| Channel | Purpose |
|---------|---------|
| `settings:getAppSettings` | Load app settings |
| `settings:setAppSettings` | Save app settings (partial update) |
| `agentSkills:getStatus` | Bundled skills, tools and install state per folder |
| `agentSkills:install` | Install one skill for the chosen tools (main plans the folders) |
| `agentSkills:uninstall` | Remove a managed skill (backs up edits first) |
| `agentSkills:getPrompt` | Skill as one copyable prompt |
| `agentSkills:getSource` | Original files of a bundled skill |
| `agentSkills:reveal` | Show an installed skill in Finder |
| `workspace:getAll` | Get all registered workspaces |
| `workspace:register` | Register new workspace |
| `workspace:unregister` | Remove workspace from registry |
| `maek:init` | Initialize `.maek` folder in workspace |

---

## Key Color System

The app supports dynamic accent colors via CSS variables:
- Settings store updates `--color-swiss-red` CSS variable
- Applied on startup via `useInitializeSettings` hook
- Available colors: Swiss Red, Blue, Green, Purple, Orange, Pink

---

---

## Related Files (Outside Feature)

| File | Purpose |
|------|---------|
| `src/main/index.ts` | IPC handlers for settings operations |
| `src/preload/index.ts` | IPC bridge |
| `src/shared/types.ts` | AppSettings IPC contracts |
| `src/main/maek/maekManager.ts` | `.maek` folder initialization |
