import { SidebarClose, SidebarOpen } from 'lucide-react'

import { cn } from '@renderer/lib/utils'
import { Button } from './button'

interface PanelToggleProps {
  side: 'left' | 'right'
  isOpen: boolean
  onToggle: () => void
  className?: string
}

export function PanelToggle({ side, isOpen, onToggle, className }: PanelToggleProps) {
  const Icon = isOpen ? SidebarClose : SidebarOpen

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={onToggle}
      className={cn(
        'h-full w-9 shrink-0 rounded-none text-muted-foreground hover:bg-muted',
        side === 'left' ? 'pl-0' : 'pr-0',
        className
      )}
      aria-label={isOpen ? `Close ${side} panel` : `Open ${side} panel`}
    >
      <Icon className="h-4 w-4" />
    </Button>
  )
}

