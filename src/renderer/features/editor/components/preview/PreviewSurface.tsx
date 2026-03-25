import type { CSSProperties, ReactElement, ReactNode } from 'react'
import { cn } from '@renderer/lib/utils'

interface PreviewSurfaceProps {
  children: ReactNode
  className?: string
  style?: CSSProperties
}

export function PreviewSurface({ children, className, style }: PreviewSurfaceProps): ReactElement {
  return (
    <div className={cn('preview-surface', className)} style={style}>
      {children}
    </div>
  )
}
