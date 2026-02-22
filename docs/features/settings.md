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
│   └── ApiKeyInput.tsx        # Per-provider API key input row
├── hooks/
│   ├── useApiKeys.ts          # Load/save/delete API keys via IPC
│   └── useInitializeSettings.ts # Load settings on app start
├── stores/
│   └── settingsStore.ts       # Modal state, API keys, app settings (Zustand)
├── types.ts                   # SettingsPage, ProviderConfig, AppSettings, KeyColor
├── README.md
└── index.ts                   # Public API
```

---

## Pages

| Page | Description |
|------|-------------|
| General | Appearance (theme, key color), editor settings (font, size, spacing), keybinding reference |
| Intelligence | LLM API key management, model enable/disable, default model selection |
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

The settings feature manages `.maek` workspace folders:
- Workspaces are registered in `electron-store`
- Each workspace has a `.maek/config.json` with metadata
- Data page supports adding/removing workspace folders
- Workspace list is shown in Explorer folder selector

---

## IPC Channels

| Channel | Purpose |
|---------|---------|
| `settings:getApiKeys` | Load all saved API keys |
| `settings:setApiKey` | Save API key for provider |
| `settings:deleteApiKey` | Remove API key for provider |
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

Anthropic, OpenAI, Google, Groq, Mistral, Cohere

## Available Models

| Provider | Models |
|----------|--------|
| Anthropic | Claude 4 Opus, Claude 4 Sonnet, Claude 4 Haiku |
| OpenAI | GPT-4o, GPT-4o Mini |
| Google | Gemini 2.0 Flash, Gemini 2.0 Pro |
| Groq | Llama 3.3 70B, Mixtral 8x7B |
| Mistral | Mistral Large, Mistral Medium |
| Cohere | Command R+, Command R |

---

## Related Files (Outside Feature)

| File | Purpose |
|------|---------|
| `src/main/index.ts` | IPC handlers for settings operations |
| `src/preload/index.ts` | IPC bridge |
| `src/shared/types.ts` | AppSettings type |
| `src/main/maek/maekManager.ts` | `.maek` folder initialization |
