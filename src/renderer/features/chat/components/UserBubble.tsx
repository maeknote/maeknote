import { FileText } from 'lucide-react'
import type { ChatMessage } from '../types'

interface UserBubbleProps {
  message: ChatMessage
}

export function UserBubble({ message }: UserBubbleProps) {
  const hasText = message.content.trim().length > 0
  const hasImages = message.imageAttachments && message.imageAttachments.length > 0

  return (
    <div className="flex flex-col items-end min-w-0 gap-1">
      {message.attachments && message.attachments.length > 0 && (
        <div className="flex flex-wrap justify-end gap-1 ml-12 max-w-[85%] self-end">
          {message.attachments.map((a) => (
            <span
              key={a.id}
              className="inline-flex items-center gap-1 text-xs text-muted-text bg-surface-overlay rounded-md px-2 py-0.5"
            >
              <FileText className="w-3 h-3 shrink-0" />
              <span className="truncate max-w-[160px]">
                {a.fileName}
                {a.kind === 'snippet' && a.startLine != null && a.endLine != null
                  ? `:${a.startLine}-${a.endLine}`
                  : ''}
              </span>
            </span>
          ))}
        </div>
      )}
      {hasImages && (
        <div className="flex flex-wrap justify-end gap-1.5 ml-12 max-w-[85%] self-end">
          {message.imageAttachments!.map((img) => (
            <img
              key={img.id}
              src={img.dataUrl}
              alt={img.fileName}
              className="w-20 h-20 rounded-lg object-cover"
            />
          ))}
        </div>
      )}
      {hasText && (
        <div className="ml-12 min-w-0 max-w-[85%] self-end w-fit text-sm text-neutral-ink whitespace-pre-wrap break-words break-all bg-surface-overlay rounded-2xl px-4 py-2.5">
          {message.content}
        </div>
      )}
    </div>
  )
}
