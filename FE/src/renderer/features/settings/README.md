# Settings Feature

Settings modal for application configuration. Accessed via gear icon in the Explorer sidebar footer.

## Structure

```
features/settings/
├── components/
│   ├── SettingsModal.tsx      # Portal-based full-screen overlay modal
│   ├── SettingsSidebar.tsx    # Left sidebar navigation (4 pages)
│   ├── GeneralPage.tsx        # Appearance: theme, font size, language
│   ├── IntelligencePage.tsx   # API keys, default model, usage
│   ├── DataPage.tsx           # Workspace, GitHub, import/export
│   ├── KeybindingsPage.tsx    # Keyboard shortcuts (display only)
│   └── ApiKeyInput.tsx        # Per-provider API key input row
├── hooks/
│   └── useApiKeys.ts          # Load/save/delete API keys via IPC
├── stores/
│   └── settingsStore.ts       # Modal state + API keys (Zustand)
├── types.ts                   # SettingsPage, ProviderConfig
├── README.md
└── index.ts                   # Public API
```

## Pages

| Page | Description |
|------|-------------|
| General | Appearance settings (theme, font size, language) |
| Intelligence | LLM API key management, default model, usage tracking |
| Data | Workspace/folder management, GitHub connection, import/export |
| Keybindings | Keyboard shortcut reference (display only) |

## IPC Channels

| Channel | Purpose |
|---------|---------|
| `settings:getApiKeys` | Load all stored API keys |
| `settings:setApiKey` | Save API key for a provider |
| `settings:deleteApiKey` | Remove API key for a provider |

## Providers

Anthropic, OpenAI, Google, Groq, Mistral, Cohere
