import { PanelLeftClose, PanelRightClose } from 'lucide-react'
import { Button } from './button'
import { cn } from '@renderer/lib/utils'

interface SidebarToggleProps {
  direction: 'left' | 'right'
  isOpen: boolean
  onClick: () => void
  className?: string
}

export function SidebarToggle({
  direction,
  isOpen,
  onClick,
  className,
}: SidebarToggleProps) {
  const Icon = direction === 'left' ? PanelLeftClose : PanelRightClose

  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={onClick}
      className={cn('h-8 w-8', className)}
      aria-label={isOpen ? `Collapse ${direction} sidebar` : `Expand ${direction} sidebar`}
    >
      <Icon
        className={cn('h-4 w-4 transition-transform', {
          'rotate-180': !isOpen && direction === 'left',
          '-rotate-180': !isOpen && direction === 'right',
        })}
      />
    </Button>
  )
}
