import type { ReactElement } from 'react'
import { FileWarning } from 'lucide-react'

export function UnsupportedFileView(): ReactElement {
  return (
    <div className="h-full flex items-center justify-center bg-surface">
      <div className="flex flex-col items-center gap-3 text-center px-6">
        <FileWarning className="w-8 h-8 text-muted-text opacity-70" />
        <p className="text-sm text-neutral-ink">
          This file format is not currently supported for preview.
        </p>
      </div>
    </div>
  )
}
