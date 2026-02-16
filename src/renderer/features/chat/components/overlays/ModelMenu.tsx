import { useEffect, useState } from 'react'
import { Settings } from 'lucide-react'
import { ALL_MODELS } from '@shared/ai-models'
import { useSettingsStore, useAppSettings, useApiKeys } from '../../../settings'
import { FloatingMenu, MenuItem, MenuSeparator } from '@renderer/shared/components'
import { ProviderIcon } from '../ProviderIcon'

interface ModelMenuProps {
  anchorEl: HTMLButtonElement
  selectedModel: string
  onSelect: (modelId: string) => void
  onClose: () => void
}

export function ModelMenu({ anchorEl, selectedModel, onSelect, onClose }: ModelMenuProps) {
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const appSettings = useAppSettings()
  const apiKeys = useApiKeys()

  // Filter to only show models that are enabled and have an API key
  const availableModels = ALL_MODELS.filter((m) => {
    const isEnabled = appSettings.enabledModels.includes(m.id)
    const hasKey = !!apiKeys[m.providerId]
    return isEnabled && hasKey
  })

  // Pass anchor coordinates and let FloatingMenu handle overflow adjustment
  useEffect(() => {
    const rect = anchorEl.getBoundingClientRect()
    setPosition({
      x: rect.left,
      y: rect.top
    })
  }, [anchorEl])

  return (
    <FloatingMenu
      isOpen={!!position}
      position={position}
      onClose={onClose}
      minWidth={200}
      offset={0}
    >
      {availableModels.length === 0 ? (
        <div className="px-3 py-2 text-xs text-muted-text">
          No models available. Add an API key and enable models in Settings.
        </div>
      ) : (
        availableModels.map((model) => (
          <MenuItem
            key={model.id}
            label={model.label}
            selected={selectedModel === model.id}
            onClick={() => onSelect(model.id)}
            icon={<ProviderIcon providerId={model.providerId} size={16} />}
          />
        ))
      )}
      <MenuSeparator />
      <MenuItem
        icon={<Settings className="w-3.5 h-3.5" />}
        label="Settings..."
        onClick={() => {
          onClose()
          useSettingsStore.getState().openSettings('intelligence')
        }}
      />
    </FloatingMenu>
  )
}
