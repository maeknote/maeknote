import { ApiKeyInput } from './ApiKeyInput'
import type { ProviderConfig } from '../types'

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

export function ModelsPage() {
  return (
    <div className="space-y-6">
      {/* API Keys Section */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">API Keys</h3>
        <div className="space-y-1">
          {PROVIDERS.map((provider) => (
            <ApiKeyInput key={provider.id} provider={provider} />
          ))}
        </div>
      </section>

      {/* Usage Section (placeholder) */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Usage</h3>
        <p className="text-sm text-muted-text">
          Usage tracking will be available in a future update.
        </p>
      </section>
    </div>
  )
}
