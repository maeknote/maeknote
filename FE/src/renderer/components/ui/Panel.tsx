import { type ReactNode } from 'react'

import { cn } from '@renderer/lib/utils'

interface PanelProps {
  title: string
  children: ReactNode
  className?: string
  bodyClassName?: string
}

export function Panel({ title, children, className, bodyClassName }: PanelProps) {
  return (
    <div className={cn('flex h-full flex-col', className)}>
      <div className="h-10 flex items-center border-b border-border bg-background px-3 text-xs font-medium tracking-[0.08em] text-muted-foreground uppercase select-none">
        {title}
      </div>
      <div className={cn('flex-1 overflow-y-auto', bodyClassName)}>{children}</div>
    </div>
  )
}

