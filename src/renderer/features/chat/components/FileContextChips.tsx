import { X, FileText } from 'lucide-react'
import { useAttachments, useFileContextStore } from '../stores/fileContextStore'
import type { FileAttachment } from '../types'

interface FileContextChipsProps {
  onRemove?: (attachment: FileAttachment) => void
}

export function FileContextChips({ onRemove }: FileContextChipsProps) {
  const attachments = useAttachments()

  if (attachments.length === 0) return null

  return (
    <div className="flex flex-wrap gap-1.5 px-2 pt-1.5">
      {attachments.map((a) => (
        <span
          key={a.id}
          className="inline-flex items-center gap-1 bg-surface-overlay rounded-md px-2 py-0.5 text-xs text-muted-text"
        >
          <FileText className="w-3 h-3 shrink-0" />
          <span className="truncate max-w-[160px]">
            {a.fileName}
            {a.kind === 'snippet' && a.startLine != null && a.endLine != null
              ? `:${a.startLine}-${a.endLine}`
              : ''}
          </span>
          <button
            className="ml-0.5 hover:text-neutral-ink transition-colors"
            onClick={() =>
              onRemove ? onRemove(a) : useFileContextStore.getState().removeAttachment(a.id)
            }
            aria-label={`Remove ${a.fileName}`}
          >
            <X className="w-3 h-3" />
          </button>
        </span>
      ))}
    </div>
  )
}
