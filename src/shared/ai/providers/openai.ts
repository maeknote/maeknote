import type { AIProviderDef } from '../types'

export const OPENAI_PROVIDER: AIProviderDef = {
  id: 'openai',
  label: 'OpenAI',
  description: 'GPT models',
  docsUrl: 'https://platform.openai.com/api-keys',
  models: [
    {
      id: 'gpt-5.2-pro',
      sdkModelId: 'gpt-5.2-pro',
      label: 'GPT 5.2 Pro',
      providerId: 'openai',
      status: 'active',
      releaseTrack: 'stable',
      recommended: false,
      capabilities: { streaming: true, vision: true },
      testPrompt: 'Reply with exactly OK.'
    },
    {
      id: 'gpt-5.2',
      sdkModelId: 'gpt-5.2',
      label: 'GPT 5.2',
      providerId: 'openai',
      status: 'active',
      releaseTrack: 'stable',
      recommended: true,
      capabilities: { streaming: true, vision: true },
      testPrompt: 'Reply with exactly OK.'
    },
    {
      id: 'gpt-5-mini',
      sdkModelId: 'gpt-5-mini',
      label: 'GPT 5 Mini',
      providerId: 'openai',
      status: 'active',
      releaseTrack: 'stable',
      recommended: false,
      capabilities: { streaming: true, vision: true },
      testPrompt: 'Reply with exactly OK.'
    },
    {
      id: 'gpt-5-nano',
      sdkModelId: 'gpt-5-nano',
      label: 'GPT 5 Nano',
      providerId: 'openai',
      status: 'active',
      releaseTrack: 'stable',
      recommended: false,
      capabilities: { streaming: true, vision: true },
      testPrompt: 'Reply with exactly OK.'
    }
  ]
}
