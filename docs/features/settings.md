# Settings Feature

> Settings modal for application configuration

Access via the gear icon at the bottom of the Explorer sidebar.

---

## Structure

```
features/settings/
├── components/
│   ├── SettingsModal.tsx      # Portal-based fullscreen overlay modal
│   ├── SettingsSidebar.tsx    # Left sidebar navigation (4 pages)
│   ├── GeneralPage.tsx        # Appearance, editor, keybindings
│   ├── IntelligencePage.tsx   # API keys, model selection and management
│   ├── DataPage.tsx           # Workspace folders, GitHub, import
│   ├── AboutPage.tsx          # App info and links
│   ├── ApiKeyInput.tsx        # Per-provider API key input row
│   └── ProviderCard.tsx       # Provider accordion, API key state, smoke test
├── hooks/
│   ├── useApiKeys.ts          # Load/save/delete API keys via IPC
│   └── useInitializeSettings.ts # Load settings on app start
├── stores/
│   └── settingsStore.ts       # Modal state, API keys, app settings (Zustand)
├── types.ts                   # SettingsPage, ProviderConfig, AppSettings, KeyColor
└── index.ts                   # Public API
```

---

## Pages

| Page | Description |
|------|-------------|
| General | Appearance (theme, key color), editor settings (font, size, spacing), keybinding reference |
| Intelligence | LLM API key management, catalog-driven model enable/disable, default model selection, provider smoke tests |
| Data | Workspace folder management (.maek), GitHub connection, import options |
| About | App version, website/GitHub links |

---

## State

### App Settings (Persisted via electron-store)

| Setting | Description |
|---------|-------------|
| `theme` | Light/Dark/System |
| `keyColor` | Accent color: red, blue, green, purple, orange, pink |
| `editor.fontFamily` | Editor font (coming soon) |
| `editor.fontSize` | Editor font size (coming soon) |
| `editor.lineSpacing` | Editor line height (coming soon) |
| `defaultModel` | Default LLM model ID |
| `enabledModels` | List of enabled model IDs |
| `layout.isLeftCollapsed` | Explorer panel collapse state |
| `layout.isRightCollapsed` | Chat panel collapse state |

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
| `settings:getApiKeys` | Load all saved API keys |
| `settings:setApiKey` | Save API key for provider |
| `settings:deleteApiKey` | Remove API key for provider |
| `settings:ai:smokeTest` | Run a lightweight provider/model smoke test |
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

## LLM Providers

The current catalog is defined in `src/shared/ai/catalog.ts` and exposes three providers:

- Anthropic
- OpenAI
- Google

## Available Models

| Provider | Models |
|----------|--------|
| Anthropic | Claude Opus 4.6, Claude Sonnet 4.6, Claude Haiku 4.5 |
| OpenAI | GPT 5.2 Pro, GPT 5.2, GPT 5 Mini, GPT 5 Nano |
| Google | Gemini 3 Pro, Gemini 3 Flash |

Smoke test behavior:
- The provider card picks the recommended active model for the provider when available
- The main process runs a short `generateText()` request with a provider-specific API key
- The UI shows latency and a bounded preview or an actionable error

---

## Related Files (Outside Feature)

| File | Purpose |
|------|---------|
| `src/main/index.ts` | IPC handlers for settings operations |
| `src/main/ai/smokeTest.ts` | Shared provider smoke-test runner |
| `src/preload/index.ts` | IPC bridge |
| `src/shared/types.ts` | AppSettings and smoke-test IPC contracts |
| `src/shared/ai/catalog.ts` | Provider/model catalog source of truth |
| `src/main/maek/maekManager.ts` | `.maek` folder initialization |
