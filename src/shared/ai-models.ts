export type AIProviderId = 'anthropic' | 'openai' | 'google'

export interface AIModelDef {
  id: string
  sdkModelId: string
  label: string
  providerId: AIProviderId
}

export interface AIProviderDef {
  id: AIProviderId
  label: string
  description: string
  docsUrl: string
  models: AIModelDef[]
}

export const AI_PROVIDERS: AIProviderDef[] = [
  {
    id: 'anthropic',
    label: 'Anthropic',
    description: 'Claude models',
    docsUrl: 'https://console.anthropic.com/',
    models: [
      {
        id: 'claude-opus-4-6',
        sdkModelId: 'claude-opus-4-6',
        label: 'Claude Opus 4.6',
        providerId: 'anthropic'
      },
      {
        id: 'claude-sonnet-4-6',
        sdkModelId: 'claude-sonnet-4-6',
        label: 'Claude Sonnet 4.6',
        providerId: 'anthropic'
      },
      {
        id: 'claude-haiku-4-5',
        sdkModelId: 'claude-haiku-4-5-20251001',
        label: 'Claude Haiku 4.5',
        providerId: 'anthropic'
      }
    ]
  },
  {
    id: 'openai',
    label: 'OpenAI',
    description: 'GPT models',
    docsUrl: 'https://platform.openai.com/api-keys',
    models: [
      {
        id: 'gpt-5.2-pro',
        sdkModelId: 'gpt-5.2-pro',
        label: 'GPT 5.2 Pro',
        providerId: 'openai'
      },
      {
        id: 'gpt-5.2',
        sdkModelId: 'gpt-5.2',
        label: 'GPT 5.2',
        providerId: 'openai'
      },
      {
        id: 'gpt-5-mini',
        sdkModelId: 'gpt-5-mini',
        label: 'GPT 5 Mini',
        providerId: 'openai'
      },
      {
        id: 'gpt-5-nano',
        sdkModelId: 'gpt-5-nano',
        label: 'GPT 5 Nano',
        providerId: 'openai'
      }
    ]
  },
  {
    id: 'google',
    label: 'Google',
    description: 'Gemini models',
    docsUrl: 'https://aistudio.google.com/apikey',
    models: [
      {
        id: 'gemini-3-pro',
        sdkModelId: 'gemini-3-pro-preview',
        label: 'Gemini 3 Pro',
        providerId: 'google'
      },
      {
        id: 'gemini-3-flash',
        sdkModelId: 'gemini-3-flash-preview',
        label: 'Gemini 3 Flash',
        providerId: 'google'
      }
    ]
  }
]

export const ALL_MODELS: AIModelDef[] = AI_PROVIDERS.flatMap((p) => p.models)

export function getModelById(id: string): AIModelDef | undefined {
  return ALL_MODELS.find((m) => m.id === id)
}

export function getProviderById(id: AIProviderId): AIProviderDef | undefined {
  return AI_PROVIDERS.find((p) => p.id === id)
}

export function getModelsByProvider(providerId: AIProviderId): AIModelDef[] {
  return ALL_MODELS.filter((m) => m.providerId === providerId)
}
