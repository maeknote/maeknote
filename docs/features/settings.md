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
| About | App version, website/GitHub links |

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
