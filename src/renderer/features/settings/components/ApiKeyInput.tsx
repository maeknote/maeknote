import { useState, useCallback } from 'react'
import { Eye, EyeOff, ExternalLink, Trash2 } from 'lucide-react'
import { useApiKeys as useApiKeyValues } from '../stores/settingsStore'
import { useApiKeys as useApiKeyActions } from '../hooks/useApiKeys'
import type { ProviderConfig } from '../types'

interface ApiKeyInputProps {
  provider: ProviderConfig
}

export function ApiKeyInput({ provider }: ApiKeyInputProps) {
  const apiKeys = useApiKeyValues()
  const { saveApiKey, deleteApiKey } = useApiKeyActions()

  const storedKey = apiKeys[provider.id] ?? ''
  const [inputValue, setInputValue] = useState('')
  const [isVisible, setIsVisible] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  const hasStoredKey = storedKey.length > 0
  const hasUnsavedInput = inputValue.length > 0

  const maskedKey = hasStoredKey
    ? `${storedKey.slice(0, 4)}${'*'.repeat(Math.max(storedKey.length - 8, 4))}${storedKey.slice(-4)}`
    : ''

  const handleSave = useCallback(async () => {
    if (!inputValue.trim()) return
    setIsSaving(true)
    await saveApiKey(provider.id, inputValue.trim())
    setInputValue('')
    setIsVisible(false)
    setIsSaving(false)
  }, [inputValue, provider.id, saveApiKey])

  const handleDelete = useCallback(async () => {
    await deleteApiKey(provider.id)
  }, [provider.id, deleteApiKey])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') handleSave()
    },
    [handleSave]
  )

  return (
    <div className="flex items-start gap-3 py-2">
      {/* Provider info */}
      <div className="w-[100px] shrink-0">
        <div className="flex items-center gap-1">
          <span className="text-sm font-medium text-neutral-ink">{provider.label}</span>
          <a
            href={provider.docsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-muted-text hover:text-neutral-ink transition-colors"
          >
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
        <span className="text-xs text-muted-text">{provider.description}</span>
      </div>

      {/* Input area */}
      <div className="flex-1 flex items-center gap-2">
        {hasStoredKey && !hasUnsavedInput ? (
          <div className="flex-1 flex items-center gap-2">
            <span className="text-sm font-mono text-muted-text truncate">
              {isVisible ? storedKey : maskedKey}
            </span>
            <button
              onClick={() => setIsVisible(!isVisible)}
              className="w-6 h-6 flex items-center justify-center rounded text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors shrink-0"
            >
              {isVisible ? (
                <EyeOff className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              onClick={handleDelete}
              className="w-6 h-6 flex items-center justify-center rounded text-muted-text hover:text-maek-red hover:bg-[var(--color-destructive-hover-bg)] transition-colors shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="flex-1 flex items-center gap-2">
            <input
              type={isVisible ? 'text' : 'password'}
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={hasStoredKey ? 'Replace existing key...' : 'Enter API key...'}
              className="flex-1 text-sm bg-input-bg border border-input-border rounded-lg px-3 py-1.5 text-neutral-ink placeholder:text-muted-text/60 font-mono"
              style={{ outline: 'none', boxShadow: 'none' }}
              spellCheck={false}
            />
            <button
              onClick={() => setIsVisible(!isVisible)}
              className="w-6 h-6 flex items-center justify-center rounded text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors shrink-0"
            >
              {isVisible ? (
                <EyeOff className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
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
    </div>
  )
}
