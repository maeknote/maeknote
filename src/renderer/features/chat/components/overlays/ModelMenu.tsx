import { useEffect, useState } from 'react'
import { Check, Settings } from 'lucide-react'
import { MODELS } from '../../stores/chatStore'
import { useSettingsStore } from '../../../settings'
import { FloatingMenu, MenuItem, MenuSeparator } from '@renderer/shared/components'
import type { ModelId } from '../../types'

interface ModelMenuProps {
  anchorEl: HTMLButtonElement
  selectedModel: ModelId
  onSelect: (modelId: string) => void
  onClose: () => void
}

export function ModelMenu({ anchorEl, selectedModel, onSelect, onClose }: ModelMenuProps) {
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)

  // Calculate position from anchor (above the trigger)
  useEffect(() => {
    const rect = anchorEl.getBoundingClientRect()
    // Estimate menu height (approx 40px per item + padding)
    const estimatedHeight = (MODELS.length + 1) * 40 + 20
    setPosition({
      x: rect.left,
      y: Math.max(8, rect.top - estimatedHeight - 8),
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
      {MODELS.map((model) => (
        <MenuItem
          key={model.id}
          label={model.label}
          selected={selectedModel === model.id}
          onClick={() => onSelect(model.id)}
          icon={selectedModel === model.id ? <Check className="w-3.5 h-3.5" /> : undefined}
        />
      ))}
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
