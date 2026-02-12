import { ApiKeyInput } from './ApiKeyInput'
import { useSettingsStore, useAppSettings, useApiKeys } from '../stores/settingsStore'
import type { ProviderConfig } from '../types'
import { AVAILABLE_MODELS } from '../types'
import type { LLMProvider } from '@shared/types'

const PROVIDERS: ProviderConfig[] = [
  {
    id: 'anthropic',
    label: 'Anthropic',
    description: 'Claude models',
    docsUrl: 'https://console.anthropic.com/',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    description: 'GPT models',
    docsUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'google',
    label: 'Google',
    description: 'Gemini models',
    docsUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'groq',
    label: 'Groq',
    description: 'Fast inference',
    docsUrl: 'https://console.groq.com/keys',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    description: 'Mistral models',
    docsUrl: 'https://console.mistral.ai/api-keys/',
  },
  {
    id: 'cohere',
    label: 'Cohere',
    description: 'Command models',
    docsUrl: 'https://dashboard.cohere.com/api-keys',
  },
]

// Group models by provider
function groupModelsByProvider() {
  const groups: Record<LLMProvider, typeof AVAILABLE_MODELS> = {
    anthropic: [],
    openai: [],
    google: [],
    groq: [],
    mistral: [],
    cohere: [],
  }

  AVAILABLE_MODELS.forEach((model) => {
    groups[model.provider].push(model)
  })

  return groups
}

export function IntelligencePage() {
  const appSettings = useAppSettings()
  const apiKeys = useApiKeys()
  const toggleModelEnabled = useSettingsStore((s) => s.toggleModelEnabled)
  const updateDefaultModel = useSettingsStore((s) => s.updateDefaultModel)

  const modelGroups = groupModelsByProvider()

  // Get enabled models for default model selector
  const enabledModels = AVAILABLE_MODELS.filter((m) =>
    appSettings.enabledModels.includes(m.id)
  )

  const handleDefaultModelChange = (modelId: string) => {
    updateDefaultModel(modelId || null)
    // TODO: Persist to electron-store via IPC
  }

  const handleToggleModel = (modelId: string) => {
    toggleModelEnabled(modelId)

    // If disabling the current default model, clear the default
    if (appSettings.defaultModel === modelId && appSettings.enabledModels.includes(modelId)) {
      updateDefaultModel(null)
    }

    // TODO: Persist to electron-store via IPC
  }

  return (
    <div className="space-y-8">
      {/* API Keys Section */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">API Keys</h3>
        <div className="space-y-1">
          {PROVIDERS.map((provider) => (
            <ApiKeyInput key={provider.id} provider={provider} />
          ))}
        </div>
      </section>

      {/* Model Management Section */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Models</h3>

        {/* Default Model Selector */}
        <div className="mb-4 pb-4 border-b border-black/5">
          <div className="flex items-center justify-between">
            <span className="text-sm text-neutral-ink">Default Model</span>
            <select
              className="px-3 py-1.5 rounded-lg text-sm border border-black/10 bg-white/50 text-neutral-ink outline-none min-w-[180px]"
              value={appSettings.defaultModel || ''}
              onChange={(e) => handleDefaultModelChange(e.target.value)}
              disabled={enabledModels.length === 0}
            >
              <option value="">Select a model</option>
              {enabledModels.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.label}
                </option>
              ))}
            </select>
          </div>
          {enabledModels.length === 0 && (
            <p className="text-xs text-muted-text mt-2">
              Enable at least one model below to set a default.
            </p>
          )}
        </div>

        {/* Model List by Provider */}
        <div className="space-y-4">
          {PROVIDERS.map((provider) => {
            const models = modelGroups[provider.id]
            const hasApiKey = !!apiKeys[provider.id]

            return (
              <div key={provider.id}>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs text-muted-text">{provider.label}</span>
                  {!hasApiKey && (
                    <span className="text-xs text-muted-text/60">(API key required)</span>
                  )}
                </div>
                <div className="rounded-lg border border-black/5 bg-white/40 divide-y divide-black/5">
                  {models.map((model) => {
                    const isEnabled = appSettings.enabledModels.includes(model.id)
                    const isDisabled = !hasApiKey

                    return (
                      <div
                        key={model.id}
                        className="flex items-center justify-between px-3 py-2"
                      >
                        <span
                          className={`text-sm ${isDisabled ? 'text-muted-text/50' : 'text-neutral-ink'}`}
                        >
                          {model.label}
                        </span>
                        <label className="relative inline-flex items-center cursor-pointer">
                          <input
                            type="checkbox"
                            className="sr-only peer"
                            checked={isEnabled}
                            onChange={() => handleToggleModel(model.id)}
                            disabled={isDisabled}
                          />
                          <div
                            className={`
                              w-9 h-5 rounded-full transition-colors
                              ${isDisabled ? 'bg-black/10 cursor-not-allowed' : 'bg-black/10 peer-focus:ring-2 peer-focus:ring-swiss-red/20'}
                              peer-checked:bg-swiss-red
                              after:content-[''] after:absolute after:top-0.5 after:left-0.5
                              after:bg-white after:rounded-full after:h-4 after:w-4
                              after:transition-transform after:shadow-sm
                              peer-checked:after:translate-x-4
                            `}
                          />
                        </label>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* Usage Section */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Usage</h3>
        <p className="text-sm text-muted-text">
          Usage tracking will be available in a future update.
        </p>
      </section>
    </div>
  )
}
