import { useState } from 'react'
import { Copy, Check, FileInput, WandSparkles } from 'lucide-react'
import { useCodeInsert } from '../hooks/useCodeInsert'
import { DiffPreview } from './DiffPreview'

interface CodeBlockProps {
  language: string
  code: string
}

function extractFilePath(rawCode: string): { filePath: string | null; code: string } {
  const normalized = rawCode.replace(/\r\n/g, '\n')
  const lines = normalized.split('\n')
  const firstLine = lines[0]?.trim() ?? ''
  const match = firstLine.match(/^\/\/\s*filepath:\s*(.+)$/)

  if (!match) {
    return { filePath: null, code: rawCode }
  }

  return {
    filePath: match[1].trim(),
    code: lines.slice(1).join('\n').replace(/^\n/, '')
  }
}

export function CodeBlock({ language, code }: CodeBlockProps) {
  const [copied, setCopied] = useState(false)
  const [showDiffPreview, setShowDiffPreview] = useState(false)
  const { insertToEditor } = useCodeInsert()
  const parsed = extractFilePath(code)
  const displayCode = parsed.code

  const handleCopy = () => {
    navigator.clipboard.writeText(displayCode)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleInsert = () => {
    insertToEditor(displayCode, language)
  }

  return (
    <div className="chat-code-block">
      <div className="chat-code-block-header">
        <div className="flex min-w-0 items-center gap-2">
          <span>{language}</span>
          {parsed.filePath && (
            <span className="chat-code-block-path" title={parsed.filePath}>
              {parsed.filePath}
            </span>
          )}
        </div>
        <div className="chat-code-block-actions">
          {parsed.filePath && (
            <button
              className="chat-code-block-btn"
              onClick={() => setShowDiffPreview((value) => !value)}
              type="button"
              aria-label="Apply to file"
              data-tooltip="Apply"
            >
              <WandSparkles className="w-3 h-3" />
            </button>
          )}
          <button
            className="chat-code-block-btn"
            onClick={handleCopy}
            type="button"
            aria-label={copied ? 'Copied' : 'Copy'}
            data-tooltip={copied ? 'Copied' : 'Copy'}
          >
            {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
          </button>
          <button
            className="chat-code-block-btn"
            onClick={handleInsert}
            type="button"
            aria-label="Insert"
            data-tooltip="Insert"
          >
            <FileInput className="w-3 h-3" />
          </button>
        </div>
      </div>
      <pre>
        <code>{displayCode}</code>
      </pre>
      {parsed.filePath && showDiffPreview && (
        <DiffPreview
          filePath={parsed.filePath}
          newContent={displayCode}
          onApply={() => setShowDiffPreview(false)}
          onCancel={() => setShowDiffPreview(false)}
        />
      )}
    </div>
  )
}
