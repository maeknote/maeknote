import { useCallback, type KeyboardEvent } from 'react'
import { AlertTriangle, ChevronDown, ChevronRight, FileCode2 } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import type { TabItem } from '../types'
import { getFrontmatterLineCount } from '../utils/frontmatter'
import { useTabStore } from '../stores/tabStore'

interface FrontmatterPanelProps {
  tab: TabItem
  onSave: () => void
}

export function FrontmatterPanel({ tab, onSave }: FrontmatterPanelProps) {
  const { toggleFrontmatterExpanded, updateFrontmatterRaw } = useTabStore()
  const lineCount = getFrontmatterLineCount(tab.frontmatter.raw)
  const isInvalid = Boolean(tab.frontmatter.validationError)

  const handleToggle = useCallback(() => {
    toggleFrontmatterExpanded(tab.id)
  }, [tab.id, toggleFrontmatterExpanded])

  const handleSaveKeyDown = useCallback(
    (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        onSave()
      }
    },
    [onSave]
  )

  return (
    <section className="mx-8 mb-3 mt-3 shrink-0 overflow-hidden rounded-xl border border-input-border bg-input-bg">
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={tab.frontmatter.expanded}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-overlay"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          {tab.frontmatter.expanded ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-text" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-text" />
          )}
          <FileCode2 className={cn('h-4 w-4 shrink-0', isInvalid ? 'text-red-600 dark:text-red-400' : 'text-muted-text')} />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-neutral-ink">Frontmatter</span>
              <span className="text-xs text-muted-text">{lineCount} lines</span>
            </div>
            {isInvalid && (
              <p className="mt-0.5 truncate text-xs text-red-600 dark:text-red-400">
                YAML syntax error
              </p>
            )}
          </div>
        </div>
        {isInvalid && (
          <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700 dark:bg-red-500/10 dark:text-red-300">
            Invalid
          </span>
        )}
      </button>

      {tab.frontmatter.expanded && (
        <div className="border-t border-[var(--color-border-subtle)] px-4 pb-4 pt-3">
          <textarea
            value={tab.frontmatter.raw ?? ''}
            onChange={(event) => updateFrontmatterRaw(tab.id, event.target.value)}
            onKeyDown={handleSaveKeyDown}
            spellCheck={false}
            wrap="soft"
            className="min-h-[180px] w-full resize-y rounded-lg border border-input-border bg-surface px-4 py-3 font-mono text-[13px] leading-6 text-neutral-ink outline-none transition-colors focus:border-[var(--color-input-border-focus)]"
          />

          {tab.frontmatter.validationError && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{tab.frontmatter.validationError}</span>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
