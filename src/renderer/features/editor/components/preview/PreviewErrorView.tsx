import { TriangleAlert } from 'lucide-react'

interface PreviewErrorViewProps {
  title?: string
  message: string
}

export function PreviewErrorView({
  title = 'Preview unavailable',
  message,
}: PreviewErrorViewProps) {
  return (
    <div className="h-full flex items-center justify-center bg-surface px-6">
      <div className="max-w-md flex flex-col items-center gap-3 text-center">
        <TriangleAlert className="w-8 h-8 text-muted-text opacity-70" />
        <p className="text-sm text-neutral-ink">{title}</p>
        <p className="text-xs text-muted-text">{message}</p>
      </div>
    </div>
  )
}
