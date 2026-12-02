import { PaneGrip } from './PaneGrip'
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode
} from 'react'
import { Check, Copy, Ellipsis, Link2, ListTree } from 'lucide-react'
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
import { parseYamlToProperties } from '../utils/yamlProperties'
import type { NoteBacklinks } from './backlinks/BacklinksSection'
import { Breadcrumb } from './Breadcrumb'
import { SplitLayoutControl } from './SplitLayoutControl'
import { useFileRename } from './file-header/useFileRename'

interface TitleBarProps {
  tab: TabItem
  /** Present for a document in the split layout; popups have no pane target. */
  paneId?: string
  onRename: (newFileName: string) => Promise<void>
  /** Receives the element that format views portal their actions into. */
  actionsRef?: (element: HTMLDivElement | null) => void
  /** Extra built-in actions rendered after the slot. */
  actions?: ReactNode
  /** Backlinks of the open note; shows a count that scrolls to the list. */
  backlinks?: NoteBacklinks
  /** Called after the properties panel is opened, to scroll it into view. */
  onPropertiesOpened?: () => void
}

function getTypeLabel(tab: TabItem): string | undefined {
  if (tab.viewKind === 'database') return 'Database'
  return undefined
}

/**
 * Shared 32px file header for every viewer (Markdown, previews, databases). Shows the folder path, an inline-editable
 * name with a fixed extension or type label, the format's actions (slot), and
 * the Markdown-only copy / properties / backlinks controls, and the split layout control.
 */
export function TitleBar({
  tab,
  paneId,
  onRename,
  actionsRef,
  actions,
  backlinks,
  onPropertiesOpened
}: TitleBarProps): ReactElement {
  const typeLabel = getTypeLabel(tab)
  const rename = useFileRename({
    fileName: tab.name,
    onRename,
    preserveExtension: !typeLabel
  })
  const [copied, setCopied] = useState(false)
  const [actionsExpanded, setActionsExpanded] = useState(false)
  const toolbarId = useId()
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Escape reverts, then blurs; the blur must not submit the reverted draft.
  const { showToast } = useToast()
  const toggleFrontmatterExpanded = useTabStore((s) => s.toggleFrontmatterExpanded)
  const setFrontmatterViewMode = useTabStore((s) => s.setFrontmatterViewMode)

  const isMarkdown = isEditableMarkdownTab(tab)
  const hasFrontmatter = isMarkdown && tab.frontmatter.hasFrontmatter
  const isFrontmatterInvalid = Boolean(tab.frontmatter.validationError)
  const frontmatterMode = tab.frontmatter.viewMode ?? 'properties'
  const frontmatterRaw = tab.frontmatter.raw
  const propertyCount = useMemo(() => {
    if (!hasFrontmatter) return 0
    // Invalid YAML has no keys to count; fall back to its line count.
    if (isFrontmatterInvalid) return getFrontmatterLineCount(frontmatterRaw)
    return parseYamlToProperties(frontmatterRaw).properties.length
  }, [hasFrontmatter, isFrontmatterInvalid, frontmatterRaw])
  const backlinkCount = backlinks?.items?.length ?? 0

  const handleToggleProperties = useCallback(() => {
    const opening = !tab.frontmatter.expanded
    toggleFrontmatterExpanded(tab.id)
    if (opening) onPropertiesOpened?.()
  }, [tab.id, tab.frontmatter.expanded, toggleFrontmatterExpanded, onPropertiesOpened])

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
      <div className="file-header-row">
        <div className="file-header-title" title={tab.id}>
          {paneId && <PaneGrip paneId={paneId} documentId={tab.id} name={tab.name} />}
          <Breadcrumb tab={tab} />
          {/* The input width follows its content (invisible sizer) so the
            extension label sits right after the name. */}
          <span className="relative inline-flex min-w-[2ch] max-w-full shrink">
            <span className="invisible whitespace-pre text-xs font-medium" aria-hidden="true">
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
              spellCheck={false}
              aria-label={typeLabel ? `${typeLabel} name` : 'File name'}
              className="absolute inset-0 m-0 h-full w-full border-none bg-transparent p-0 text-xs font-medium text-neutral-ink caret-neutral-ink placeholder:text-muted-text disabled:opacity-50"
              style={{ outline: 'none', boxShadow: 'none' }}
              placeholder="Untitled"
            />
          </span>
          {rename.extension && (
            <span className="file-header-file-type shrink-0 select-none text-xs text-muted-text">
              {rename.extension}
            </span>
          )}
          {typeLabel && (
            <span className="file-header-file-type ml-2 shrink-0 select-none text-xs text-muted-text">
              {typeLabel}
            </span>
          )}
          {hasFrontmatter && isFrontmatterInvalid && (
            <span className="ml-2 shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-medium text-red-700 dark:bg-red-500/10 dark:text-red-300">
              Invalid YAML
            </span>
          )}
        </div>

        <div className="file-header-pane-actions">
          <button
            type="button"
            className="icon-button file-header-more"
            aria-label="File actions"
            aria-expanded={actionsExpanded}
            aria-controls={toolbarId}
            data-tooltip="File actions"
            onClick={() => setActionsExpanded((expanded) => !expanded)}
          >
            <Ellipsis size={16} />
          </button>
          <SplitLayoutControl paneId={paneId} />
          {actions}
        </div>

        <div id={toolbarId} className="file-header-toolbar" data-expanded={actionsExpanded}>
          <div ref={actionsRef} className="file-header-actions" />
          <div className="file-header-note-actions">
            {hasFrontmatter && (
              <>
                {tab.frontmatter.expanded && (
                  <button
                    type="button"
                    onClick={() =>
                      setFrontmatterViewMode(
                        tab.id,
                        frontmatterMode === 'raw' ? 'properties' : 'raw'
                      )
                    }
                    disabled={isFrontmatterInvalid}
                    data-tooltip={
                      isFrontmatterInvalid ? 'Fix YAML errors to switch view' : undefined
                    }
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
                  onClick={handleToggleProperties}
                  className={cn(
                    'file-header-meta-button',
                    tab.frontmatter.expanded && 'bg-surface-overlay text-neutral-ink'
                  )}
                  aria-label={
                    tab.frontmatter.expanded
                      ? 'Hide properties'
                      : `Show ${propertyCount} ${propertyCount === 1 ? 'property' : 'properties'}`
                  }
                  aria-pressed={tab.frontmatter.expanded}
                >
                  <ListTree size={14} className="shrink-0" />
                  <span className="tabular-nums">{propertyCount}</span>
                  <span className="file-header-meta-label">
                    {propertyCount === 1 ? 'property' : 'properties'}
                  </span>
                </button>
              </>
            )}
            {backlinks && backlinkCount > 0 && (
              <button
                type="button"
                onClick={backlinks.reveal}
                className="file-header-meta-button"
                aria-label={`Show ${backlinkCount} ${backlinkCount === 1 ? 'backlink' : 'backlinks'}`}
              >
                <Link2 size={14} className="shrink-0" />
                <span className="tabular-nums">{backlinkCount}</span>
                <span className="file-header-meta-label">
                  {backlinkCount === 1 ? 'backlink' : 'backlinks'}
                </span>
              </button>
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
          </div>
        </div>
      </div>
    </div>
  )
}
