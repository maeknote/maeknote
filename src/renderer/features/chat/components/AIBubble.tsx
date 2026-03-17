import {
  useState,
  useEffect,
  useRef,
  isValidElement,
  type ClipboardEvent,
  type ReactNode
} from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import { Copy, Check } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { CodeBlock } from './CodeBlock'
import type { ChatMessage } from '../types'

interface AIBubbleProps {
  message: ChatMessage
  isStreaming: boolean
  isLastMessage: boolean
}

export function AIBubble({ message, isStreaming, isLastMessage }: AIBubbleProps) {
  const [copied, setCopied] = useState(false)
  const markdownRef = useRef<HTMLDivElement>(null)

  if (isStreaming && isLastMessage && !message.content) {
    return <StreamingWaiting />
  }

  const showCopyButton = !(isStreaming && isLastMessage)

  const handleCopy = () => {
    navigator.clipboard.writeText(message.content)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleMarkdownCopy = (event: ClipboardEvent<HTMLDivElement>) => {
    const container = markdownRef.current
    const selection = window.getSelection()

    if (!container || !selection || selection.rangeCount === 0 || selection.isCollapsed) {
      return
    }

    const range = selection.getRangeAt(0)
    const startInContainer = container.contains(range.startContainer)
    const endInContainer = container.contains(range.endContainer)

    if (!startInContainer || !endInContainer) {
      return
    }

    const selectedText = normalizeSelectionText(selection.toString())
    const fullRenderedText = normalizeSelectionText(container.innerText)

    if (!selectedText || selectedText !== fullRenderedText) {
      return
    }

    event.preventDefault()
    event.clipboardData.setData('text/plain', message.content)
  }

  return (
    <div className="group relative flex justify-start min-w-0">
      <div
        ref={markdownRef}
        className={cn(
          'mr-8 flex-1 min-w-0 overflow-hidden text-sm text-neutral-ink chat-ai-markdown',
          isStreaming && isLastMessage && 'streaming-cursor'
        )}
        onCopy={handleMarkdownCopy}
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
                    code={extractTextContent(children).replace(/\n$/, '')}
                  />
                )
              }
              return (
                <code className={className} {...props}>
                  {children}
                </code>
              )
            }
          }}
        >
          {message.content}
        </ReactMarkdown>
      </div>
      {showCopyButton && (
        <button
          className="chat-ai-copy-btn"
          onClick={handleCopy}
          aria-label="Copy message"
          data-tooltip={copied ? undefined : 'Copy'}
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5" />
              <span className="chat-ai-copy-label">Copied</span>
            </>
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
        </button>
      )}
    </div>
  )
}

function extractTextContent(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') {
    return ''
  }

  if (typeof node === 'string' || typeof node === 'number') {
    return String(node)
  }

  if (Array.isArray(node)) {
    return node.map((child) => extractTextContent(child)).join('')
  }

  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractTextContent(node.props.children)
  }

  return ''
}

function normalizeSelectionText(text: string): string {
  return text
    .replace(/\u200B/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const WAITING_PHRASES = [
  'Thinking...',
  'Generating...',
  'Brewing...',
  'Cooking...',
  'Crunching...',
  'Pondering...',
  'Conjuring...',
  'Assembling...',
  'Wiring neurons...',
  'Almost there...'
]

function StreamingWaiting() {
  const [phraseIndex, setPhraseIndex] = useState(0)
  const [charCount, setCharCount] = useState(0)
  const [isErasing, setIsErasing] = useState(false)
  const text = WAITING_PHRASES[phraseIndex]

  useEffect(() => {
    if (!isErasing) {
      if (charCount < text.length) {
        const timer = setTimeout(() => setCharCount((c) => c + 1), 70)
        return () => clearTimeout(timer)
      }
      const pause = setTimeout(() => setIsErasing(true), 1500)
      return () => clearTimeout(pause)
    }

    if (charCount > 0) {
      const timer = setTimeout(() => setCharCount((c) => c - 1), 30)
      return () => clearTimeout(timer)
    }
    setIsErasing(false)
    setPhraseIndex((i) => (i + 1) % WAITING_PHRASES.length)
    return undefined
  }, [charCount, isErasing, text.length])

  return (
    <div className="flex justify-start min-w-0">
      <div className="mr-8 flex items-center gap-2">
        <span className="streaming-waiting-dot" />
        <span className="streaming-waiting-text text-xs">
          {text.slice(0, charCount)}
          <span className="streaming-waiting-cursor">▏</span>
        </span>
      </div>
    </div>
  )
}
