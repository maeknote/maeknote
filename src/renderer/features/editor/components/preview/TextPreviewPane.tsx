import { useMemo, useState, type ReactElement, type ReactNode } from 'react'
import { Check, Copy, WrapText } from 'lucide-react'
import { common, createLowlight } from 'lowlight'
import { cn } from '@renderer/lib/utils'
import type { PreviewFormatProps } from './types'
import { PreviewSurface } from './PreviewSurface'

const lowlight = createLowlight(common)

const CODE_LANGUAGE_BY_EXTENSION: Record<string, string> = {
  '.css': 'css',
  '.html': 'xml',
  '.ini': 'ini',
  '.js': 'javascript',
  '.json': 'json',
  '.jsx': 'javascript',
  '.py': 'python',
  '.sh': 'bash',
  '.sql': 'sql',
  '.toml': 'ini',
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.xml': 'xml',
  '.yaml': 'yaml',
  '.yml': 'yaml'
}

const CODE_LANGUAGE_BY_BASENAME: Record<string, string> = {
  '.env': 'plaintext',
  dockerfile: 'plaintext',
  makefile: 'plaintext'
}

type HighlightNode =
  | { type: 'text'; value: string }
  | {
      type: 'element'
      tagName: string
      properties?: { className?: string[] | string }
      children?: HighlightNode[]
    }

export function TextPreviewPane({ source }: PreviewFormatProps): ReactElement {
  const [isWrapped, setIsWrapped] = useState(false)
  const [copied, setCopied] = useState(false)

  const content = useMemo(() => {
    const decoder = new TextDecoder('utf-8')
    return decoder.decode(new Uint8Array(source.bytes))
  }, [source.bytes])

  const language = useMemo(() => {
    if (source.originalFormat !== 'code') return null
    return inferCodeLanguage(source.filePath)
  }, [source.filePath, source.originalFormat])

  const highlightedTree = useMemo<HighlightNode[] | null>(() => {
    if (source.originalFormat !== 'code') return null

    try {
      return lowlight.highlight(language ?? 'plaintext', content).children as HighlightNode[]
    } catch {
      return null
    }
  }, [content, language, source.originalFormat])

  const lineCount = useMemo(() => {
    if (content.length === 0) return 0
    return content.split(/\r\n|\r|\n/).length
  }, [content])

  const handleCopy = (): void => {
    navigator.clipboard.writeText(content)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="h-full flex flex-col bg-[#d7d9df]">
      <div className="preview-frame-toolbar flex-wrap gap-y-2">
        <div className="flex min-w-0 items-center gap-2">
          <div className="preview-frame-chip">
            {source.originalFormat === 'code' ? 'Code preview' : 'Text preview'}
          </div>
          <div className="preview-frame-chip">{formatLineCount(lineCount)}</div>
          <div className="preview-frame-chip font-mono text-[11px] uppercase tracking-[0.16em]">
            {source.originalFormat === 'code' ? (language ?? 'plaintext') : 'plain text'}
          </div>
        </div>
        <div className="ml-auto flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setIsWrapped((value) => !value)}
            className="preview-frame-icon-button"
            aria-label={isWrapped ? 'Disable line wrap' : 'Enable line wrap'}
            aria-pressed={isWrapped}
            data-tooltip={isWrapped ? 'Disable wrap' : 'Enable wrap'}
          >
            <WrapText className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="preview-frame-icon-button"
            aria-label={copied ? 'Copied' : 'Copy'}
            data-tooltip={copied ? 'Copied' : 'Copy'}
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto px-5 py-5">
        <PreviewSurface className="mx-auto w-full max-w-[min(1200px,100%)] overflow-hidden bg-[#fcfcfd]">
          <div className={cn('text-preview-shell', isWrapped && 'is-wrapped')}>
            {content.length > 0 ? (
              <pre className="text-preview-pre">
                <code
                  className={cn(
                    'text-preview-code',
                    source.originalFormat === 'code' && 'hljs',
                    language && `language-${language}`
                  )}
                >
                  {highlightedTree ? renderHighlightNodes(highlightedTree) : content}
                </code>
              </pre>
            ) : (
              <div className="text-preview-empty">This file is empty.</div>
            )}
          </div>
        </PreviewSurface>
      </div>
    </div>
  )
}

function renderHighlightNodes(nodes: HighlightNode[]): ReactNode[] {
  return nodes.map((node, index) => renderHighlightNode(node, `node-${index}`))
}

function renderHighlightNode(node: HighlightNode, key: string): ReactNode {
  if (node.type === 'text') {
    return node.value
  }

  return (
    <span key={key} className={toClassName(node.properties?.className)}>
      {node.children ? renderHighlightNodes(node.children) : null}
    </span>
  )
}

function toClassName(value: string[] | string | undefined): string | undefined {
  if (Array.isArray(value)) return value.join(' ')
  return value
}

function inferCodeLanguage(filePath: string): string | null {
  const lowerBaseName = getBaseName(filePath).toLowerCase()
  return (
    CODE_LANGUAGE_BY_BASENAME[lowerBaseName] ??
    CODE_LANGUAGE_BY_EXTENSION[getExtension(lowerBaseName)] ??
    null
  )
}

function getBaseName(filePath: string): string {
  const normalized = filePath.replaceAll('\\', '/')
  const segments = normalized.split('/')
  return segments[segments.length - 1] ?? normalized
}

function getExtension(fileName: string): string {
  const dotIndex = fileName.lastIndexOf('.')
  if (dotIndex <= 0) return ''
  return fileName.slice(dotIndex)
}

function formatLineCount(count: number): string {
  if (count === 1) return '1 line'
  return `${count} lines`
}
