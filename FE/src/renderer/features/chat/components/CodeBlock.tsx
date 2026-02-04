import { useState } from 'react'
import { Copy, Check, FileInput } from 'lucide-react'
import { useCodeInsert } from '../hooks/useCodeInsert'

interface CodeBlockProps {
  language: string
  code: string
}

export function CodeBlock({ language, code }: CodeBlockProps) {
  const [copied, setCopied] = useState(false)
  const { insertToEditor } = useCodeInsert()

  const handleCopy = () => {
    navigator.clipboard.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleInsert = () => {
    insertToEditor(code, language)
  }

  return (
    <div className="chat-code-block">
      <div className="chat-code-block-header">
        <span>{language}</span>
        <div className="chat-code-block-actions">
          <button className="chat-code-block-btn" onClick={handleCopy}>
            {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button className="chat-code-block-btn" onClick={handleInsert}>
            <FileInput className="w-3 h-3" />
            Insert
          </button>
        </div>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  )
}
