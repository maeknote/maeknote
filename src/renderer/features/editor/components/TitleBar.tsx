import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { Check, Copy, ListTree } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useToast } from '@renderer/shared/components'
import type { TabItem } from '../types'
import {
  getFrontmatterLineCount,
  getTabFileContent,
  isEditableMarkdownTab
} from '../utils/frontmatter'
import { flushEditBuffers } from '../services/editBuffers'
import { useTabStore } from '../stores/tabStore'
import { Breadcrumb } from './Breadcrumb'
import { useFileRename } from './file-header/useFileRename'

interface TitleBarProps {
  tab: TabItem
  onRename: (newFileName: string) => Promise<void>
  /** Receives the element that format views portal their actions into. */
  actionsRef?: (element: HTMLDivElement | null) => void
  /** Extra built-in actions rendered after the slot. */
  actions?: ReactNode
}

function getTypeLabel(tab: TabItem): string | undefined {
  if (tab.viewKind === 'database') return 'Database'
  if (tab.viewKind === 'meeting') return 'Meeting'
  return undefined
}

/**
 * Shared 48px file header for every viewer (Markdown, previews, databases,
 * meeting notes, settings folders). Shows the folder path, an inline-editable
 * name with a fixed extension or type label, the format's actions (slot), and
 * the Markdown-only copy / properties controls.
 */
export function TitleBar({ tab, onRename, actionsRef, actions }: TitleBarProps): ReactElement {
  const typeLabel = getTypeLabel(tab)
  const canRename = tab.viewKind !== 'workspace-settings'
  const rename = useFileRename({
    fileName: tab.name,
    onRename,
    preserveExtension: !typeLabel,
    disabled: !canRename
  })
  const [copied, setCopied] = useState(false)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Escape reverts, then blurs; the blur must not submit the reverted draft.
  const { showToast } = useToast()
  const toggleFrontmatterExpanded = useTabStore((s) => s.toggleFrontmatterExpanded)
  const setFrontmatterViewMode = useTabStore((s) => s.setFrontmatterViewMode)

  const isMarkdown = isEditableMarkdownTab(tab)
  const hasFrontmatter = isMarkdown && tab.viewKind !== 'meeting' && tab.frontmatter.hasFrontmatter
  const isFrontmatterInvalid = Boolean(tab.frontmatter.validationError)
  const frontmatterMode = tab.frontmatter.viewMode ?? 'properties'
  const propertyCount = hasFrontmatter ? getFrontmatterLineCount(tab.frontmatter.raw) : 0

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  const handleCopyMarkdown = useCallback(async () => {
    if (!isEditableMarkdownTab(tab)) return
    try {
      // Copy what the user sees, including a property value still being typed.
      await flushEditBuffers(tab.sessionId)
      const latest = useTabStore.getState().tabs.find((t) => t.sessionId === tab.sessionId) ?? tab
      await navigator.clipboard.writeText(getTabFileContent(latest))
      setCopied(true)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000)
    } catch {
      showToast('Failed to copy file content', 'error')
    }
  }, [tab, showToast])

  return (
    <div className="file-header" data-file-header>
      <div className="file-header-title" title={tab.id}>
        <Breadcrumb tab={tab} />
        {/* The input width follows its content (invisible sizer) so the
            extension label sits right after the name. */}
        <span className="relative inline-flex min-w-[2ch] max-w-full shrink">
          <span className="invisible whitespace-pre text-sm font-medium" aria-hidden="true">
            {rename.value || 'Untitled'}
          </span>
          <input
            ref={rename.inputRef}
            type="text"
            value={rename.value}
            onChange={(event) => rename.onChange(event.target.value)}
            onBlur={rename.onBlur}
            onKeyDown={rename.onKeyDown}
            disabled={rename.isSubmitting}
            readOnly={!canRename}
            spellCheck={false}
            aria-label={typeLabel ? `${typeLabel} name` : 'File name'}
            className="absolute inset-0 m-0 h-full w-full border-none bg-transparent p-0 text-sm font-medium text-neutral-ink caret-neutral-ink placeholder:text-muted-text disabled:opacity-50"
            style={{ outline: 'none', boxShadow: 'none' }}
            placeholder="Untitled"
          />
        </span>
        {rename.extension && (
          <span className="shrink-0 select-none text-sm text-muted-text">{rename.extension}</span>
        )}
        {typeLabel && (
          <span className="ml-2 shrink-0 select-none text-sm text-muted-text">{typeLabel}</span>
        )}
        {hasFrontmatter && isFrontmatterInvalid && (
          <span className="ml-2 shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-medium text-red-700 dark:bg-red-500/10 dark:text-red-300">
            Invalid YAML
          </span>
        )}
      </div>

      <div ref={actionsRef} className="file-header-actions" />

      <div className="flex shrink-0 items-center gap-1">
        {hasFrontmatter && (
          <>
            {tab.frontmatter.expanded && (
              <button
                type="button"
                onClick={() =>
                  setFrontmatterViewMode(tab.id, frontmatterMode === 'raw' ? 'properties' : 'raw')
                }
                disabled={isFrontmatterInvalid}
                data-tooltip={isFrontmatterInvalid ? 'Fix YAML errors to switch view' : undefined}
                className={cn(
                  'frontmatter-mode-switch',
                  isFrontmatterInvalid && 'frontmatter-mode-switch--disabled'
                )}
              >
                {isFrontmatterInvalid || frontmatterMode === 'raw' ? 'Properties' : 'Source'}
              </button>
            )}
            <button
              type="button"
              onClick={() => toggleFrontmatterExpanded(tab.id)}
              className={cn('icon-button', tab.frontmatter.expanded && 'bg-surface-overlay')}
              aria-label={
                tab.frontmatter.expanded
                  ? 'Hide properties'
                  : `Show ${propertyCount} ${propertyCount === 1 ? 'property' : 'properties'}`
              }
              aria-pressed={tab.frontmatter.expanded}
            >
              <ListTree size={14} />
            </button>
          </>
        )}
        {isMarkdown && (
          <button
            type="button"
            onClick={handleCopyMarkdown}
            className="icon-button"
            aria-label={copied ? 'Copied' : 'Copy note'}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </button>
        )}
        {actions}
      </div>
    </div>
  )
}
