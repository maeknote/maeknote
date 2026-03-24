import { useCallback, type KeyboardEvent } from 'react'
import { AlertTriangle, ChevronDown, ChevronRight, FileCode2 } from 'lucide-react'
import { Button } from '@renderer/shared/components'
import { cn } from '@renderer/lib/utils'
import type { TabItem } from '../types'
import { getFrontmatterLineCount } from '../utils/frontmatter'
import { useTabStore } from '../stores/tabStore'

interface FrontmatterPanelProps {
  tab: TabItem
  onSave: () => void
}

export function FrontmatterPanel({ tab, onSave }: FrontmatterPanelProps) {
  const { toggleFrontmatterExpanded, toggleFrontmatterWrap, updateFrontmatterRaw } = useTabStore()
  const lineCount = getFrontmatterLineCount(tab.frontmatter.raw)
  const isInvalid = Boolean(tab.frontmatter.validationError)

  const handleToggle = useCallback(() => {
    toggleFrontmatterExpanded(tab.id)
  }, [tab.id, toggleFrontmatterExpanded])

  const handleWrapToggle = useCallback(() => {
    toggleFrontmatterWrap(tab.id)
  }, [tab.id, toggleFrontmatterWrap])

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
    <section className="mx-8 mb-3 mt-3 shrink-0 rounded-2xl border border-border-gray/70 bg-[rgba(255,255,255,0.68)] backdrop-blur-sm">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <button
          type="button"
          onClick={handleToggle}
          className="flex min-w-0 items-center gap-2 text-left text-sm text-neutral-ink"
        >
          {tab.frontmatter.expanded ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-text" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-text" />
          )}
          <FileCode2 className="h-4 w-4 shrink-0 text-maek-red" />
          <span className="font-medium">YAML</span>
          <span className="text-xs text-muted-text">{lineCount} lines</span>
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-[11px] font-medium',
              isInvalid
                ? 'bg-red-100 text-red-700'
                : 'bg-emerald-100 text-emerald-700'
            )}
          >
            {isInvalid ? 'Invalid YAML' : 'Valid YAML'}
          </span>
        </button>

        <div className="flex items-center gap-2">
          {tab.frontmatter.expanded && (
            <Button type="button" variant="ghost" size="sm" onClick={handleWrapToggle}>
              {tab.frontmatter.wrap ? 'Wrap On' : 'Wrap Off'}
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={handleToggle}>
            {tab.frontmatter.expanded ? 'Hide' : 'Show'}
          </Button>
        </div>
      </div>

      {tab.frontmatter.expanded && (
        <div className="border-t border-border-gray/60 px-4 pb-4 pt-3">
          <div className="mb-2 flex items-center justify-between gap-3 text-xs text-muted-text">
            <span>Raw YAML is preserved exactly as edited.</span>
            <span>{tab.frontmatter.lineEnding === '\r\n' ? 'CRLF' : 'LF'}</span>
          </div>

          <textarea
            value={tab.frontmatter.raw ?? ''}
            onChange={(event) => updateFrontmatterRaw(tab.id, event.target.value)}
            onKeyDown={handleSaveKeyDown}
            spellCheck={false}
            wrap={tab.frontmatter.wrap ? 'soft' : 'off'}
            className={cn(
              'min-h-[180px] w-full resize-y rounded-xl border border-border-gray/70 bg-[rgba(255,255,255,0.8)] px-4 py-3 font-mono text-[13px] leading-6 text-neutral-ink',
              'outline-none transition-colors focus:border-maek-red/60',
              !tab.frontmatter.wrap && 'overflow-x-auto whitespace-pre'
            )}
          />

          {tab.frontmatter.validationError && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{tab.frontmatter.validationError}</span>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
