import { useState, useCallback } from 'react'
import {
  ChevronRight,
  ChevronDown,
  Eye,
  EyeOff,
  ExternalLink,
  Trash2,
  Check,
  Star
} from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useToast } from '@renderer/shared/components'
import type { AISmokeTestResult } from '@shared/types'
import type { ProviderConfig, ModelConfig } from '../types'

interface ProviderCardProps {
  provider: ProviderConfig
  models: ModelConfig[]
  apiKey: string | undefined
  enabledModels: string[]
  defaultModel: string | null
  isExpanded: boolean
  onToggleExpand: () => void
  onToggleModel: (modelId: string) => void
  onSaveApiKey: (key: string) => Promise<void>
  onDeleteApiKey: () => Promise<void>
  onSmokeTest?: () => Promise<AISmokeTestResult>
  smokeTestModelLabel?: string | null
}

export function ProviderCard({
  provider,
  models,
  apiKey,
  enabledModels,
  defaultModel,
  isExpanded,
  onToggleExpand,
  onToggleModel,
  onSaveApiKey,
  onDeleteApiKey,
  onSmokeTest,
  smokeTestModelLabel
}: ProviderCardProps) {
  const [inputValue, setInputValue] = useState('')
  const [isVisible, setIsVisible] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isSmokeTesting, setIsSmokeTesting] = useState(false)
  const [smokeTestMessage, setSmokeTestMessage] = useState<string | null>(null)
  const [smokeTestStatus, setSmokeTestStatus] = useState<'idle' | 'passed' | 'failed'>('idle')
  const { showToast } = useToast()

  const hasApiKey = !!apiKey && apiKey.length > 0
  const hasUnsavedInput = inputValue.length > 0
  const enabledCount = models.filter((m) => enabledModels.includes(m.id)).length

  const maskedKey = hasApiKey
    ? `${apiKey.slice(0, 4)}${'•'.repeat(Math.max(apiKey.length - 8, 4))}${apiKey.slice(-4)}`
    : ''

  const handleSave = useCallback(async () => {
    if (!inputValue.trim()) return
    setIsSaving(true)
    await onSaveApiKey(inputValue.trim())
    setInputValue('')
    setIsVisible(false)
    setIsSaving(false)
  }, [inputValue, onSaveApiKey])

  const handleDelete = useCallback(async () => {
    await onDeleteApiKey()
  }, [onDeleteApiKey])

  const handleSmokeTest = useCallback(async () => {
    if (!onSmokeTest || !hasApiKey) return

    setIsSmokeTesting(true)
    setSmokeTestMessage(null)

    const result = await onSmokeTest()

    if (result.success) {
      setSmokeTestStatus('passed')
      setSmokeTestMessage(
        `Passed with ${smokeTestModelLabel ?? result.modelId} in ${result.latencyMs}ms`
      )
      showToast(`Provider test passed for ${provider.label}`, 'success')
    } else {
      setSmokeTestStatus('failed')
      setSmokeTestMessage(result.error)
      showToast(result.error, 'error')
    }

    setIsSmokeTesting(false)
  }, [hasApiKey, onSmokeTest, provider.label, showToast, smokeTestModelLabel])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') handleSave()
    },
    [handleSave]
  )

  return (
    <div className="accordion-card">
      {/* Header */}
      <div className="accordion-card-header" onClick={onToggleExpand}>
        <div className="flex items-center gap-3">
          {/* Status indicator */}
          <span
            className={cn(
              'w-5 h-5 rounded-full flex items-center justify-center text-white text-[10px]',
              hasApiKey ? 'bg-maek-red' : 'bg-[var(--color-overlay-bg-strong)]'
            )}
          >
            {hasApiKey && <Check className="w-3 h-3" />}
          </span>

          {/* Provider name */}
          <span className="text-sm font-medium text-neutral-ink">{provider.label}</span>

          {/* Model count badge */}
          {hasApiKey && enabledCount > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] rounded bg-[var(--color-overlay-bg)] text-muted-text">
              {enabledCount} model{enabledCount > 1 ? 's' : ''}
            </span>
          )}
        </div>

        {/* Expand icon */}
        {isExpanded ? (
          <ChevronDown className="w-4 h-4 text-muted-text" />
        ) : (
          <ChevronRight className="w-4 h-4 text-muted-text" />
        )}
      </div>

      {/* Expanded content */}
      {isExpanded && (
        <div className="accordion-card-content">
          {/* API Key section */}
          <div className="mb-4">
            <div className="flex items-center gap-2 mb-2">
              <span className="text-xs text-muted-text">API Key</span>
              <a
                href={provider.docsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-muted-text hover:text-neutral-ink transition-colors"
                onClick={(e) => e.stopPropagation()}
              >
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            {hasApiKey && !hasUnsavedInput ? (
              <div className="flex items-center gap-2">
                <span className="flex-1 text-sm font-mono text-muted-text truncate">
                  {isVisible ? apiKey : maskedKey}
                </span>
                <button
                  onClick={() => setIsVisible(!isVisible)}
                  aria-label={isVisible ? 'Hide API key' : 'Show API key'}
                  className="w-6 h-6 flex items-center justify-center rounded text-muted-text hover:text-neutral-ink hover:bg-[var(--color-overlay-bg)] transition-colors"
                >
                  {isVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                </button>
                <button
                  onClick={handleDelete}
                  aria-label="Delete API key"
                  className="w-6 h-6 flex items-center justify-center rounded text-muted-text hover:text-maek-red hover:bg-[var(--color-destructive-hover-bg)] transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <input
                  type={isVisible ? 'text' : 'password'}
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={hasApiKey ? 'Replace existing key...' : 'Enter API key...'}
                  className="flex-1 text-sm bg-[var(--color-input-bg)] border border-[var(--color-input-border)] rounded-lg px-3 py-1.5 text-neutral-ink placeholder:text-muted-text/60 font-mono outline-none"
                  spellCheck={false}
                />
                <button
                  onClick={() => setIsVisible(!isVisible)}
                  aria-label={isVisible ? 'Hide input' : 'Show input'}
                  className="w-6 h-6 flex items-center justify-center rounded text-muted-text hover:text-neutral-ink hover:bg-[var(--color-overlay-bg)] transition-colors"
                >
                  {isVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                </button>
                {hasUnsavedInput && (
                  <button
                    onClick={handleSave}
                    disabled={isSaving}
                    className="px-3 py-1 text-xs bg-maek-red text-white rounded-lg hover:bg-maek-red/90 transition-colors disabled:opacity-50"
                  >
                    {isSaving ? 'Saving...' : 'Save'}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="mb-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-xs text-muted-text block">Smoke Test</span>
                <span className="text-xs text-muted-text/80 block truncate">
                  {smokeTestModelLabel
                    ? `Uses ${smokeTestModelLabel}`
                    : 'No active model configured for testing.'}
                </span>
              </div>
              <button
                onClick={handleSmokeTest}
                disabled={!hasApiKey || !onSmokeTest || isSmokeTesting}
                className={cn(
                  'px-3 py-1 text-xs rounded-lg transition-colors',
                  !hasApiKey || !onSmokeTest || isSmokeTesting
                    ? 'bg-[var(--color-overlay-bg)] text-muted-text cursor-not-allowed'
                    : 'bg-[var(--color-overlay-bg-strong)] text-neutral-ink hover:bg-[var(--color-overlay-bg)]'
                )}
              >
                {isSmokeTesting ? 'Testing...' : 'Test provider'}
              </button>
            </div>
            {smokeTestMessage && (
              <p
                className={cn(
                  'text-xs mt-2',
                  smokeTestStatus === 'passed' ? 'text-neutral-ink' : 'text-maek-red'
                )}
              >
                {smokeTestMessage}
              </p>
            )}
          </div>

          {/* Models section */}
          <div>
            <span className="text-xs text-muted-text mb-2 block">Models</span>
            <div className="space-y-1">
              {models.map((model) => {
                const isEnabled = enabledModels.includes(model.id)
                const isDefault = defaultModel === model.id
                const isDisabled = !hasApiKey

                return (
                  <div
                    key={model.id}
                    className={cn(
                      'flex items-center justify-between py-1.5 px-2 rounded-md transition-colors',
                      !isDisabled && 'hover:bg-[var(--color-overlay-bg)]'
                    )}
                  >
                    <div className="flex items-center gap-2.5">
                      {/* Checkbox */}
                      <button
                        onClick={() => !isDisabled && onToggleModel(model.id)}
                        disabled={isDisabled}
                        className={cn(
                          'model-checkbox',
                          isEnabled && 'checked',
                          isDisabled && 'disabled'
                        )}
                        aria-label={`Toggle ${model.label}`}
                      />
                      <span
                        className={cn(
                          'text-sm',
                          isDisabled ? 'text-muted-text/50' : 'text-neutral-ink'
                        )}
                      >
                        {model.label}
                      </span>
                      {isDefault && <Star className="w-3 h-3 text-maek-red fill-maek-red" />}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
