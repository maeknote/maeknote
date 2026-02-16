import React, { useState } from 'react'
import { ChevronRight, ChevronDown, Copy, Check } from 'lucide-react'

interface JsonBlockProps {
  title: string
  data: unknown
  defaultOpen?: boolean
}

export function JsonBlock({ title, data, defaultOpen = false }: JsonBlockProps): React.ReactNode {
  const [isOpen, setIsOpen] = useState(defaultOpen)
  const [copied, setCopied] = useState(false)

  const jsonString = JSON.stringify(data, null, 2)

  const handleCopy = async (e: React.MouseEvent): Promise<void> => {
    e.stopPropagation()
    await navigator.clipboard.writeText(jsonString)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="border border-black/[0.08] rounded-lg overflow-hidden">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="w-full flex items-center justify-between px-4 py-2.5 bg-black/[0.02] hover:bg-black/[0.04] transition-colors text-left"
      >
        <div className="flex items-center gap-2">
          {isOpen ? (
            <ChevronDown className="w-3.5 h-3.5 text-muted-text" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-muted-text" />
          )}
          <span className="text-sm font-medium text-neutral-ink">{title}</span>
          <span className="text-xs text-muted-text font-mono">
            {typeof data === 'string'
              ? `"${data.length > 40 ? data.slice(0, 40) + '…' : data}"`
              : Array.isArray(data)
                ? `Array(${data.length})`
                : data === null
                  ? 'null'
                  : typeof data === 'object'
                    ? `{${Object.keys(data).length} keys}`
                    : String(data)}
          </span>
        </div>
        <button
          onClick={handleCopy}
          className="flex items-center justify-center w-7 h-7 rounded-md text-muted-text hover:text-neutral-ink hover:bg-black/5 transition-colors"
          aria-label="Copy JSON"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-green-500" /> : <Copy className="w-3.5 h-3.5" />}
        </button>
      </button>

      {isOpen && (
        <pre className="px-4 py-3 text-xs font-mono text-neutral-ink bg-white overflow-x-auto max-h-[400px] overflow-y-auto">
          {jsonString}
        </pre>
      )}
    </div>
  )
}
