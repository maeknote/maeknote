import { AI_PROVIDERS } from './catalog'
import type { AIModelDef } from './types'

function isActiveModel(model: AIModelDef): boolean {
  return model.status !== 'deprecated' && model.status !== 'hidden'
}

export function validateAiCatalog(): string[] {
  const errors: string[] = []
  const providerIds = new Set<string>()
  const modelIds = new Set<string>()

  for (const provider of AI_PROVIDERS) {
    if (providerIds.has(provider.id)) {
      errors.push(`Duplicate provider id: ${provider.id}`)
    } else {
      providerIds.add(provider.id)
    }

    if (!provider.docsUrl.trim()) {
      errors.push(`Provider ${provider.id} is missing docsUrl`)
    }

    if (provider.models.length === 0) {
      errors.push(`Provider ${provider.id} must declare at least one model`)
    }

    const recommendedActiveModels = provider.models.filter(
      (model) => model.recommended && isActiveModel(model)
    )
    if (recommendedActiveModels.length !== 1) {
      errors.push(
        `Provider ${provider.id} must have exactly one recommended active model, found ${recommendedActiveModels.length}`
      )
    }

    const providerSdkIds = new Set<string>()

    for (const model of provider.models) {
      if (model.providerId !== provider.id) {
        errors.push(`Model ${model.id} must reference providerId ${provider.id}`)
      }

      if (modelIds.has(model.id)) {
        errors.push(`Duplicate model id: ${model.id}`)
      } else {
        modelIds.add(model.id)
      }

      if (providerSdkIds.has(model.sdkModelId)) {
        errors.push(
          `Provider ${provider.id} has duplicate sdkModelId ${model.sdkModelId}`
        )
      } else {
        providerSdkIds.add(model.sdkModelId)
      }

      if (isActiveModel(model)) {
        if (!model.capabilities) {
          errors.push(`Active model ${model.id} must declare capabilities`)
        }
        if (!model.testPrompt?.trim()) {
          errors.push(`Active model ${model.id} must declare testPrompt`)
        }
      }

      if (model.status === 'deprecated') {
        if (!model.replacementModelId && !model.sunsetAt) {
          errors.push(
            `Deprecated model ${model.id} must define replacementModelId or sunsetAt`
          )
        }
        if (model.replacementModelId === model.id) {
          errors.push(`Deprecated model ${model.id} cannot replace itself`)
        }
      }
    }

    for (const model of provider.models) {
      if (!model.replacementModelId) continue
      const replacement = provider.models.find((candidate) => candidate.id === model.replacementModelId)
      if (!replacement) {
        errors.push(
          `Model ${model.id} references missing replacementModelId ${model.replacementModelId}`
        )
      }
    }
  }

  return errors
}
