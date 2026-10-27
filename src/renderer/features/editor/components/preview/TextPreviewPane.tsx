import { useMemo, useState, type ReactElement, type ReactNode } from 'react'
import { Check, Copy, Eye, WrapText } from 'lucide-react'
import { common, createLowlight } from 'lowlight'
import { cn } from '@renderer/lib/utils'
import type { PreviewFormatProps } from './types'
import { DocumentViewer } from './DocumentViewer'
import { PreviewSurface } from './PreviewSurface'
import { useTabStore } from '../../stores/tabStore'
import { stringBytes, useReportRenderBytes } from './previewResources'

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

export function TextPreviewPane({ tab, source }: PreviewFormatProps): ReactElement {
  const [isWrapped, setIsWrapped] = useState(false)
  const [copied, setCopied] = useState(false)
  const setPreviewFormat = useTabStore((state) => state.setPreviewFormat)

  const content = useMemo(() => {
    const decoder = new TextDecoder('utf-8')
    return decoder.decode(new Uint8Array(source.bytes))
  }, [source.bytes])

  // Highlighted output roughly doubles the decoded text.
  useReportRenderBytes(stringBytes(content) * (source.originalFormat === 'code' ? 2 : 1))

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

  const handleCopy = (): void => {
    navigator.clipboard.writeText(content)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const canOpenAsHtml = /\.(html|htm)$/i.test(source.filePath)

  return (
    <DocumentViewer
      tabId={tab.id}
      toolbarActions={
        <>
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
          {canOpenAsHtml && (
            <button
              type="button"
              onClick={() => setPreviewFormat(tab.id, 'html')}
              className="preview-frame-icon-button"
              aria-label="Open HTML preview"
              data-tooltip="Open Preview"
            >
              <Eye className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="preview-frame-icon-button"
            aria-label={copied ? 'Copied' : 'Copy'}
            data-tooltip={copied ? 'Copied' : 'Copy'}
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          </button>
        </>
      }
    >
      <PreviewSurface className="text-preview-surface w-full max-w-4xl overflow-hidden">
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
    </DocumentViewer>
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
