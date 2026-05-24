import { useState, useRef } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { FloatingMenu, MenuItem } from '@renderer/shared/components'
import { ProviderCard } from './ProviderCard'
import { useSettingsStore, useAppSettings, useApiKeys } from '../stores/settingsStore'
import { useApiKeys as useApiKeyActions } from '../hooks/useApiKeys'
import { AI_PROVIDERS, ALL_MODELS, getSmokeTestModelForProvider } from '@shared/ai-models'
import { MeetingModelSettingsPanel } from '@renderer/features/meeting-notes'
import type { AIProviderId } from '@shared/ai-models'

export function IntelligencePage() {
  const appSettings = useAppSettings()
  const apiKeys = useApiKeys()
  const toggleModelEnabled = useSettingsStore((s) => s.toggleModelEnabled)
  const updateDefaultModel = useSettingsStore((s) => s.updateDefaultModel)
  const { saveApiKey, deleteApiKey } = useApiKeyActions()

  const [expandedProvider, setExpandedProvider] = useState<AIProviderId | null>('anthropic')
  const [isModelMenuOpen, setIsModelMenuOpen] = useState(false)
  const [modelMenuPosition, setModelMenuPosition] = useState<{ x: number; y: number } | null>(null)
  const modelButtonRef = useRef<HTMLButtonElement>(null)

  // Get enabled models for default model selector
  const enabledModels = ALL_MODELS.filter((m) => appSettings.enabledModels.includes(m.id))

  const selectedModel = ALL_MODELS.find((m) => m.id === appSettings.defaultModel)

  const handleDefaultModelChange = async (modelId: string) => {
    updateDefaultModel(modelId || null)
    await window.api.setAppSettings({ defaultModel: modelId || null })
    setIsModelMenuOpen(false)
  }

  const handleToggleModel = async (modelId: string) => {
    const wasEnabled = appSettings.enabledModels.includes(modelId)

    toggleModelEnabled(modelId)

    if (appSettings.defaultModel === modelId && wasEnabled) {
      updateDefaultModel(null)
      await window.api.setAppSettings({ defaultModel: null })
    }

    const newEnabledModels = wasEnabled
      ? appSettings.enabledModels.filter((id) => id !== modelId)
      : [...appSettings.enabledModels, modelId]
    await window.api.setAppSettings({ enabledModels: newEnabledModels })
  }

  const handleModelButtonClick = () => {
    if (modelButtonRef.current) {
      const rect = modelButtonRef.current.getBoundingClientRect()
      setModelMenuPosition({ x: rect.right - 220, y: rect.bottom })
      setIsModelMenuOpen(true)
    }
  }

  const handleSaveApiKey = async (providerId: string, key: string) => {
    await saveApiKey(providerId, key)
  }

  const handleDeleteApiKey = async (providerId: string) => {
    await deleteApiKey(providerId)
  }

  return (
    <div className="space-y-6">
      <MeetingModelSettingsPanel />

      {/* Divider */}
      <hr className="border-[var(--color-border-subtle)]" />

      {/* Default Model Section */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Default Model</h3>
        <div className="flex items-center justify-between">
          <span className="text-sm text-neutral-ink">Model for new chats</span>
          <button
            ref={modelButtonRef}
            onClick={handleModelButtonClick}
            disabled={enabledModels.length === 0}
            className={cn(
              'flex items-center justify-between gap-2 px-3 py-1.5 min-w-[200px]',
              'rounded-lg text-sm border border-[var(--color-input-border)] bg-[var(--color-input-bg)] text-neutral-ink',
              'outline-none transition-colors cursor-pointer',
              enabledModels.length === 0
                ? 'opacity-50 cursor-not-allowed'
                : 'hover:bg-[var(--color-overlay-bg)]'
            )}
          >
            <span>{selectedModel?.label ?? 'Select a model'}</span>
            <ChevronDown
              className={cn(
                'w-4 h-4 text-muted-text transition-transform',
                isModelMenuOpen && 'rotate-180'
              )}
            />
          </button>
        </div>
        {enabledModels.length === 0 && (
          <p className="text-xs text-muted-text mt-2">
            Enable at least one model below to set a default.
          </p>
        )}
      </section>

      {/* FloatingMenu for Default Model */}
      <FloatingMenu
        isOpen={isModelMenuOpen}
        position={modelMenuPosition}
        onClose={() => setIsModelMenuOpen(false)}
        anchorRef={modelButtonRef}
        minWidth={220}
      >
        {enabledModels.map((model) => {
          const provider = AI_PROVIDERS.find((p) => p.id === model.providerId)
          return (
            <MenuItem
              key={model.id}
              icon={<span className="w-2 h-2 rounded-full bg-maek-red" />}
              label={model.label}
              description={provider?.label}
              selected={appSettings.defaultModel === model.id}
              onClick={() => handleDefaultModelChange(model.id)}
            />
          )
        })}
      </FloatingMenu>

      {/* Divider */}
      <hr className="border-[var(--color-border-subtle)]" />

      {/* Providers Section */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Providers</h3>
        <div className="space-y-2">
          {AI_PROVIDERS.map((provider) => {
            const smokeTestModel = getSmokeTestModelForProvider(provider.id)
            return (
              <ProviderCard
                key={provider.id}
                provider={provider}
                models={provider.models}
                apiKey={apiKeys[provider.id]}
                enabledModels={appSettings.enabledModels}
                defaultModel={appSettings.defaultModel}
                isExpanded={expandedProvider === provider.id}
                onToggleExpand={() =>
                  setExpandedProvider(expandedProvider === provider.id ? null : provider.id)
                }
                onToggleModel={handleToggleModel}
                onSaveApiKey={(key) => handleSaveApiKey(provider.id, key)}
                onDeleteApiKey={() => handleDeleteApiKey(provider.id)}
                smokeTestModelLabel={smokeTestModel?.label ?? null}
                onSmokeTest={
                  smokeTestModel
                    ? async () =>
                        window.api.aiSmokeTest({
                          providerId: provider.id,
                          modelId: smokeTestModel.id
                        })
                    : undefined
                }
              />
            )
          })}
        </div>
      </section>
    </div>
  )
}
