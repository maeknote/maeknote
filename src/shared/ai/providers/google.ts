import type { AIProviderDef } from '../types'

export const GOOGLE_PROVIDER: AIProviderDef = {
  id: 'google',
  label: 'Google',
  description: 'Gemini models',
  docsUrl: 'https://aistudio.google.com/apikey',
  models: [
    {
      id: 'gemini-3-pro',
      sdkModelId: 'gemini-3-pro-preview',
      label: 'Gemini 3 Pro',
      providerId: 'google',
      status: 'active',
      releaseTrack: 'preview',
      recommended: false,
      capabilities: { streaming: true, vision: true },
      testPrompt: 'Reply with exactly OK.'
    },
    {
      id: 'gemini-3-flash',
      sdkModelId: 'gemini-3-flash-preview',
      label: 'Gemini 3 Flash',
      providerId: 'google',
      status: 'active',
      releaseTrack: 'preview',
      recommended: true,
      capabilities: { streaming: true, vision: true },
      testPrompt: 'Reply with exactly OK.'
    }
  ]
}
