import type { ChatMessage } from '../types'

interface UserBubbleProps {
  message: ChatMessage
}

export function UserBubble({ message }: UserBubbleProps) {
  return (
    <div className="flex justify-end min-w-0">
      <div className="ml-12 min-w-0 text-sm text-neutral-ink whitespace-pre-wrap bg-surface-overlay rounded-2xl px-4 py-2.5">{message.content}</div>
    </div>
  )
}
