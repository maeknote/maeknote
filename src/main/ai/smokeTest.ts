import { generateText } from 'ai'
import type { ApiKeyMap, AISmokeTestRequest, AISmokeTestResult } from '../../shared/types'
import { getModelById } from '../../shared/ai-models'
import { createModelForChat } from './registry'

const SMOKE_TEST_TIMEOUT_MS = 15_000
const MAX_OUTPUT_PREVIEW_CHARS = 140

export async function runAISmokeTest(
  req: AISmokeTestRequest,
  apiKeys: ApiKeyMap
): Promise<AISmokeTestResult> {
  const modelDef = getModelById(req.modelId)

  if (!modelDef) {
    return {
      success: false,
      providerId: req.providerId,
      modelId: req.modelId,
      error: `Unknown model: ${req.modelId}`
    }
  }

  if (modelDef.providerId !== req.providerId) {
    return {
      success: false,
      providerId: req.providerId,
      modelId: req.modelId,
      error: `Model ${req.modelId} does not belong to provider ${req.providerId}`
    }
  }

  if (!apiKeys[req.providerId]) {
    return {
      success: false,
      providerId: req.providerId,
      modelId: req.modelId,
      error: `No API key configured for ${req.providerId}`
    }
  }

  if (!modelDef.testPrompt?.trim()) {
    return {
      success: false,
      providerId: req.providerId,
      modelId: req.modelId,
      error: `Smoke test prompt is missing for ${req.modelId}`
    }
  }

  const startedAt = Date.now()

  try {
    const model = createModelForChat(req.modelId, apiKeys)
    const result = await generateText({
      model,
      prompt: modelDef.testPrompt,
      maxRetries: 0,
      maxOutputTokens: 24,
      abortSignal: AbortSignal.timeout(SMOKE_TEST_TIMEOUT_MS)
    })

    return {
      success: true,
      providerId: req.providerId,
      modelId: req.modelId,
      latencyMs: Date.now() - startedAt,
      outputPreview: result.text.trim().slice(0, MAX_OUTPUT_PREVIEW_CHARS)
    }
  } catch (err) {
    return {
      success: false,
      providerId: req.providerId,
      modelId: req.modelId,
      latencyMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : 'Smoke test failed'
    }
  }
}
