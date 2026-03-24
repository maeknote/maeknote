import type { LanguageModel } from 'ai'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createOpenAI } from '@ai-sdk/openai'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { getModelById } from '../../shared/ai-models'

export function createModelForChat(
  modelId: string,
  apiKeys: Partial<Record<string, string>>
): LanguageModel {
  const modelDef = getModelById(modelId)
  if (!modelDef) throw new Error(`Unknown model: ${modelId}`)

  const apiKey = apiKeys[modelDef.providerId]
  if (!apiKey) throw new Error(`No API key configured for ${modelDef.providerId}`)

  switch (modelDef.providerId) {
    case 'anthropic':
      return createAnthropic({ apiKey })(modelDef.sdkModelId)
    case 'openai':
      return createOpenAI({ apiKey }).responses(modelDef.sdkModelId)
    case 'google':
      return createGoogleGenerativeAI({ apiKey })(modelDef.sdkModelId)
    default:
      throw new Error(`Unsupported provider: ${modelDef.providerId}`)
  }
}
