import { LoaderCircle } from 'lucide-react'

interface PreviewLoadingViewProps {
  label: string
}

export function PreviewLoadingView({ label }: PreviewLoadingViewProps) {
  return (
    <div className="h-full flex items-center justify-center bg-surface">
      <div className="flex items-center gap-3 text-sm text-muted-text">
        <LoaderCircle className="w-4 h-4 animate-spin" />
        <span>{label}</span>
      </div>
    </div>
  )
}
