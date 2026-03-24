import { useEffect, useMemo, useState } from 'react'
import { diffLines } from 'diff'
import { useToast, Button } from '@renderer/shared/components'
import { useRootPath } from '../../explorer/stores/workspaceStore'
import { useTabStore } from '../../editor/stores/tabStore'
import { toTabOpenPayload } from '../../editor/utils/readFileView'

interface DiffPreviewProps {
  filePath: string
  newContent: string
  onApply: () => void
  onCancel: () => void
}

function resolveFilePath(filePath: string, rootPath: string | null): string {
  if (/^(?:[A-Za-z]:[\\/]|\/)/.test(filePath) || !rootPath) return filePath
  const normalizedRoot = rootPath.replace(/[\\/]+$/, '')
  const normalizedPath = filePath.replace(/^[\\/]+/, '')
  return `${normalizedRoot}/${normalizedPath}`
}

export function DiffPreview({ filePath, newContent, onApply, onCancel }: DiffPreviewProps) {
  const rootPath = useRootPath()
  const { showToast } = useToast()
  const [currentContent, setCurrentContent] = useState('')
  const [isMissingFile, setIsMissingFile] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [isApplying, setIsApplying] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const resolvedFilePath = useMemo(() => resolveFilePath(filePath, rootPath), [filePath, rootPath])

  useEffect(() => {
    let cancelled = false

    async function loadCurrentContent(): Promise<void> {
      setIsLoading(true)
      setError(null)

      const result = await window.api.readFile(resolvedFilePath)
      if (cancelled) return

      if (!result.success) {
        if (result.error === 'File not found') {
          setCurrentContent('')
          setIsMissingFile(true)
          setIsLoading(false)
          return
        }

        setError(result.error)
        setIsLoading(false)
        return
      }

      if (result.kind === 'unsupported') {
        setError('This file cannot be previewed before apply.')
        setIsLoading(false)
        return
      }

      setCurrentContent(result.content)
      setIsMissingFile(false)
      setIsLoading(false)
    }

    void loadCurrentContent()

    return () => {
      cancelled = true
    }
  }, [resolvedFilePath])

  const parts = useMemo(
    () => diffLines(currentContent, newContent, { newlineIsToken: true }),
    [currentContent, newContent]
  )

  async function handleApply(): Promise<void> {
    setIsApplying(true)

    try {
      const result = await window.api.writeFile(resolvedFilePath, newContent)
      if (!result.success) {
        showToast(result.error, 'error')
        return
      }

      const updated = await window.api.readFile(resolvedFilePath)
      if (updated.success && updated.kind === 'markdown') {
        const openTab = useTabStore.getState().tabs.find((tab) => tab.id === resolvedFilePath)
        if (openTab) {
          useTabStore.getState().reloadContent(resolvedFilePath, toTabOpenPayload(updated))
        }
      }

      showToast(
        isMissingFile ? 'File created from AI suggestion' : 'Applied changes to file',
        'success'
      )
      onApply()
    } finally {
      setIsApplying(false)
    }
  }

  return (
    <div className="chat-diff-preview">
      <div className="chat-diff-preview-header">
        <div className="min-w-0">
          <p className="chat-diff-preview-title">
            {isMissingFile ? 'Create file' : 'Review changes'}
          </p>
          <p className="chat-diff-preview-path" title={resolvedFilePath}>
            {resolvedFilePath}
          </p>
        </div>
        <div className="chat-diff-preview-actions">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={isApplying}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => void handleApply()}
            disabled={isApplying || isLoading || !!error}
          >
            {isApplying ? 'Applying...' : isMissingFile ? 'Create file' : 'Confirm Apply'}
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="chat-diff-preview-empty">Loading file...</div>
      ) : error ? (
        <div className="chat-diff-preview-error">{error}</div>
      ) : (
        <div className="chat-diff-preview-body">
          {parts.map((part, index) => (
            <div
              key={`${part.added ? 'add' : part.removed ? 'remove' : 'same'}-${index}`}
              className={[
                'chat-diff-preview-part',
                part.added ? 'is-added' : '',
                part.removed ? 'is-removed' : ''
              ]
                .filter(Boolean)
                .join(' ')}
            >
              {part.value.length === 0 ? (
                <div className="chat-diff-preview-line">
                  <span className="chat-diff-preview-gutter"> </span>
                  <span className="chat-diff-preview-content">&nbsp;</span>
                </div>
              ) : (
                part.value.split('\n').map((line, lineIndex, lines) => {
                  if (lineIndex === lines.length - 1 && line === '') return null

                  const marker = part.added ? '+' : part.removed ? '-' : ' '
                  return (
                    <div key={`${index}-${lineIndex}`} className="chat-diff-preview-line">
                      <span className="chat-diff-preview-gutter">{marker}</span>
                      <span className="chat-diff-preview-content">{line || ' '}</span>
                    </div>
                  )
                })
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
