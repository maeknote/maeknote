import { ANTHROPIC_PROVIDER } from './providers/anthropic'
import { GOOGLE_PROVIDER } from './providers/google'
import { OPENAI_PROVIDER } from './providers/openai'
import type { AIModelDef, AIProviderDef, AIProviderId } from './types'

export const AI_PROVIDERS: AIProviderDef[] = [ANTHROPIC_PROVIDER, OPENAI_PROVIDER, GOOGLE_PROVIDER]

export const ALL_MODELS: AIModelDef[] = AI_PROVIDERS.flatMap((provider) => provider.models)

export function getModelById(id: string): AIModelDef | undefined {
  return ALL_MODELS.find((model) => model.id === id)
}

export function getProviderById(id: AIProviderId): AIProviderDef | undefined {
  return AI_PROVIDERS.find((provider) => provider.id === id)
}

export function getModelsByProvider(providerId: AIProviderId): AIModelDef[] {
  return ALL_MODELS.filter((model) => model.providerId === providerId)
}

export function getActiveModelsByProvider(providerId: AIProviderId): AIModelDef[] {
  return getModelsByProvider(providerId).filter((model) => model.status !== 'hidden')
}

export function getSmokeTestModelForProvider(providerId: AIProviderId): AIModelDef | undefined {
  const models = getActiveModelsByProvider(providerId)
  return models.find((model) => model.recommended && model.status !== 'deprecated') ?? models[0]
}
