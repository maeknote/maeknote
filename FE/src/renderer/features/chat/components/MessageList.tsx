import { useMessages, useIsStreaming } from '../stores/chatStore'
import { useScrollToBottom } from '../hooks/useScrollToBottom'
import { UserBubble } from './UserBubble'
import { AIBubble } from './AIBubble'

export function MessageList() {
  const messages = useMessages()
  const isStreaming = useIsStreaming()
  const { containerRef, handleScroll } = useScrollToBottom(messages.length)

  if (messages.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-sm text-muted-text">Start a conversation</p>
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      className="flex-1 overflow-y-auto chat-scroll-hide px-4 py-3"
      onScroll={handleScroll}
    >
      <div className="flex flex-col gap-4 min-w-0">
        {messages.map((msg, index) =>
          msg.role === 'user' ? (
            <UserBubble key={msg.id} message={msg} />
          ) : (
            <AIBubble
              key={msg.id}
              message={msg}
              isStreaming={isStreaming}
              isLastMessage={index === messages.length - 1}
            />
          )
        )}
      </div>
    </div>
  )
}
