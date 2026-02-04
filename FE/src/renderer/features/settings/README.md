# Settings Feature

Settings modal for application configuration. Accessed via gear icon in the Explorer sidebar footer.

## Structure

```
features/settings/
├── components/
│   ├── SettingsModal.tsx    # Portal-based full-screen overlay modal
│   ├── SettingsSidebar.tsx  # Left sidebar navigation (General, Models)
│   ├── GeneralPage.tsx      # General settings (placeholder)
│   ├── ModelsPage.tsx       # LLM provider API key management
│   └── ApiKeyInput.tsx      # Per-provider API key input row
├── hooks/
│   └── useApiKeys.ts        # Load/save/delete API keys via IPC
├── stores/
│   └── settingsStore.ts     # Modal state + API keys (Zustand)
├── types.ts                 # SettingsPage, ProviderConfig
├── README.md
└── index.ts                 # Public API
```

## IPC Channels

| Channel | Purpose |
|---------|---------|
| `settings:getApiKeys` | Load all stored API keys |
| `settings:setApiKey` | Save API key for a provider |
| `settings:deleteApiKey` | Remove API key for a provider |

## Providers

Anthropic, OpenAI, Google, Groq, Mistral, Cohere
