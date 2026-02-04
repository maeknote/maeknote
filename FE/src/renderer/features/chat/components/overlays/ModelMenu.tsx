import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Settings } from 'lucide-react'
import { MODELS } from '../../stores/chatStore'
import { useSettingsStore } from '../../../settings'
import type { ModelId } from '../../types'

interface ModelMenuProps {
  anchorEl: HTMLButtonElement
  selectedModel: ModelId
  onSelect: (modelId: string) => void
  onClose: () => void
}

export function ModelMenu({ anchorEl, selectedModel, onSelect, onClose }: ModelMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ left: number; top: number }>({ left: 0, top: 0 })

  // Calculate position from anchor (above the trigger)
  useEffect(() => {
    const rect = anchorEl.getBoundingClientRect()
    setPosition({
      left: rect.left,
      top: rect.top - 8, // 8px gap above trigger
    })
  }, [anchorEl])

  // Viewport boundary adjustment
  useEffect(() => {
    if (menuRef.current) {
      const rect = menuRef.current.getBoundingClientRect()
      // Adjust: place menu above the anchor
      const top = position.top - rect.height
      menuRef.current.style.top = `${Math.max(8, top)}px`

      if (rect.right > window.innerWidth) {
        menuRef.current.style.left = `${position.left - rect.width + anchorEl.offsetWidth}px`
      }
    }
  }, [position, anchorEl])

  // Close on outside click and Escape
  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', handleMouseDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleMouseDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose])

  const menu = (
    <div
      ref={menuRef}
      className="chat-popover"
      style={{ left: position.left, top: position.top, minWidth: 200 }}
    >
      {MODELS.map((model) => (
        <button
          key={model.id}
          className={`chat-menu-item ${selectedModel === model.id ? 'selected' : ''}`}
          onClick={() => onSelect(model.id)}
        >
          <span style={{ flex: 1 }}>{model.label}</span>
          {selectedModel === model.id && <Check className="w-3.5 h-3.5" />}
        </button>
      ))}
      <div className="chat-menu-separator" />
      <button
        className="chat-menu-item"
        onClick={() => {
          onClose()
          useSettingsStore.getState().openSettings('intelligence')
        }}
      >
        <Settings className="w-3.5 h-3.5" />
        <span>Settings...</span>
      </button>
    </div>
  )

  return createPortal(menu, document.body)
}
