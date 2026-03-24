import type { AIProviderDef } from '../types'

export const ANTHROPIC_PROVIDER: AIProviderDef = {
  id: 'anthropic',
  label: 'Anthropic',
  description: 'Claude models',
  docsUrl: 'https://console.anthropic.com/',
  models: [
    {
      id: 'claude-opus-4-6',
      sdkModelId: 'claude-opus-4-6',
      label: 'Claude Opus 4.6',
      providerId: 'anthropic',
      status: 'active',
      releaseTrack: 'stable',
      recommended: false,
      capabilities: { streaming: true, vision: true },
      testPrompt: 'Reply with exactly OK.'
    },
    {
      id: 'claude-sonnet-4-6',
      sdkModelId: 'claude-sonnet-4-6',
      label: 'Claude Sonnet 4.6',
      providerId: 'anthropic',
      status: 'active',
      releaseTrack: 'stable',
      recommended: true,
      capabilities: { streaming: true, vision: true },
      testPrompt: 'Reply with exactly OK.'
    },
    {
      id: 'claude-haiku-4-5',
      sdkModelId: 'claude-haiku-4-5-20251001',
      label: 'Claude Haiku 4.5',
      providerId: 'anthropic',
      status: 'active',
      releaseTrack: 'stable',
      recommended: false,
      capabilities: { streaming: true, vision: true },
      testPrompt: 'Reply with exactly OK.'
    }
  ]
}
