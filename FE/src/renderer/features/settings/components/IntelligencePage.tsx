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

export function IntelligencePage() {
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

      {/* Default Model Section */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Default Model</h3>
        <div className="flex items-center gap-3">
          <select
            className="px-3 py-1.5 rounded-lg text-sm border border-black/10 bg-white/50 text-neutral-ink outline-none"
            defaultValue="claude-4-sonnet"
            disabled
          >
            <option value="claude-4-sonnet">Claude 4 Sonnet</option>
            <option value="gpt-4o">GPT-4o</option>
            <option value="gemini-2.0-flash">Gemini 2.0 Flash</option>
          </select>
          <span className="text-xs text-muted-text">Coming soon</span>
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
