import { useEffect, useRef } from 'react'
import type { SlashCommandItem } from '../../extensions/slash-command/slashCommandItems'

interface SlashMenuItemProps {
  item: SlashCommandItem
  isSelected: boolean
  onClick: () => void
  onMouseEnter: () => void
}

export function SlashMenuItem({ item, isSelected, onClick, onMouseEnter }: SlashMenuItemProps) {
  const ref = useRef<HTMLButtonElement>(null)
  const Icon = item.icon

  useEffect(() => {
    if (isSelected && ref.current) {
      ref.current.scrollIntoView({ block: 'nearest' })
    }
  }, [isSelected])

  return (
    <button
      ref={ref}
      className={`maek-slash-menu-item ${isSelected ? 'selected' : ''}`}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
    >
      <div className="maek-slash-menu-item-icon">
        <Icon />
      </div>
      <div className="maek-slash-menu-item-text">
        <span className="maek-slash-menu-item-title">{item.title}</span>
        <span className="maek-slash-menu-item-description">{item.description}</span>
      </div>
      {item.shortcut && (
        <span className="maek-slash-menu-item-shortcut">{item.shortcut}</span>
      )}
    </button>
  )
}
