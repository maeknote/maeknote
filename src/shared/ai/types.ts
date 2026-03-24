export type AIProviderId = 'anthropic' | 'openai' | 'google'

export type AIModelStatus = 'active' | 'deprecated' | 'hidden'
export type AIReleaseTrack = 'stable' | 'preview'

export interface AIModelCapabilities {
  streaming: boolean
  vision: boolean
}

export interface AIModelDef {
  id: string
  sdkModelId: string
  label: string
  providerId: AIProviderId
  status?: AIModelStatus
  releaseTrack?: AIReleaseTrack
  recommended?: boolean
  capabilities?: AIModelCapabilities
  replacementModelId?: string
  sunsetAt?: string
  testPrompt?: string
}

export interface AIProviderDef {
  id: AIProviderId
  label: string
  description: string
  docsUrl: string
  models: AIModelDef[]
}
