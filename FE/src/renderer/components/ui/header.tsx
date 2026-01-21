import { cn } from '@renderer/lib/utils'
import type { PropsWithChildren } from 'react'

interface HeaderProps extends PropsWithChildren {
  className?: string
}

/**
 * 공용 헤더 바
 * - 고정 높이: h-12 (48px)
 * - 드래그 영역: titlebar-drag-region
 */
export function Header({ children, className }: HeaderProps) {
  return (
    <div
      className={cn(
        'titlebar-drag-region h-12 px-4 flex items-center justify-between',
        'border-b border-structure-line',
        className
      )}
    >
      <div className="no-drag flex w-full items-center justify-between gap-3 text-neutral-ink">
        {children}
      </div>
    </div>
  )
}

