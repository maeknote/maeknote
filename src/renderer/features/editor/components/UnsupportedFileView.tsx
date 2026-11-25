import { useState, type ReactElement } from 'react'
import { FileWarning } from 'lucide-react'
import { Button } from '@renderer/shared/components'

export function UnsupportedFileView({
  message = 'This file format is not currently supported for preview.',
  filePath
}: {
  message?: string
  filePath?: string
}): ReactElement {
  const [error, setError] = useState<string | null>(null)
  const open = async (): Promise<void> => {
    if (!filePath) return
    try {
      const result = await window.api.openFileInDefaultApp(filePath)
      setError(result.success ? null : result.error)
    } catch {
      setError('Could not open this file in another app.')
    }
  }
  return (
    <div className="h-full flex items-center justify-center bg-surface">
      <div className="flex flex-col items-center gap-3 text-center px-6">
        <FileWarning className="w-8 h-8 text-muted-text opacity-70" />
        <p className="text-sm text-neutral-ink">{message}</p>
        {filePath && (
          <Button size="sm" variant="outline" onClick={() => void open()}>
            Open in Another App
          </Button>
        )}
        {error && (
          <p role="alert" className="text-sm text-maek-red">
            {error}
          </p>
        )}
      </div>
    </div>
  )
}
