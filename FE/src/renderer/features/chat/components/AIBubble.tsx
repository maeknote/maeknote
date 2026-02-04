import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { cn } from '@renderer/lib/utils'
import { CodeBlock } from './CodeBlock'
import type { ChatMessage } from '../types'

interface AIBubbleProps {
  message: ChatMessage
  isStreaming: boolean
  isLastMessage: boolean
}

export function AIBubble({ message, isStreaming, isLastMessage }: AIBubbleProps) {
  return (
    <div className="flex justify-start min-w-0">
      <div
        className={cn(
          'mr-8 flex-1 min-w-0 overflow-hidden text-sm text-neutral-ink chat-ai-markdown',
          isStreaming && isLastMessage && 'streaming-cursor'
        )}
      >
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={[rehypeHighlight]}
          components={{
            code({ className, children, ...props }) {
              const match = /language-(\w+)/.exec(className || '')
              if (match) {
                return (
                  <CodeBlock
                    language={match[1]}
                    code={String(children).replace(/\n$/, '')}
                  />
                )
              }
              return (
                <code className={className} {...props}>
                  {children}
                </code>
              )
            },
          }}
        >
          {message.content}
        </ReactMarkdown>
      </div>
    </div>
  )
}
