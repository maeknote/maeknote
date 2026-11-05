// Notes that link to this note, shown under its body. Read from the backlink
// index in main each time the note is shown or the index changes; nothing is
// stored in the note itself.

import { useCallback, useEffect, useState, type ReactElement } from 'react'
import { ChevronRight } from 'lucide-react'
import type { BacklinkItem } from '@shared/types'
import { cn } from '@renderer/lib/utils'
import { useWorkspaceStore } from '@renderer/features/explorer/stores/workspaceStore'

const REFRESH_DELAY_MS = 200

function useBacklinks(notePath: string): BacklinkItem[] | null {
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const [items, setItems] = useState<BacklinkItem[] | null>(null)

  useEffect(() => {
    if (!rootPath) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const load = async (): Promise<void> => {
      const result = await window.api.backlinksGet(rootPath, notePath)
      if (!cancelled && result.success) setItems(result.items)
    }
    void load()
    const unsubscribe = window.api.onBacklinksChanged((payload) => {
      if (payload.workspacePath !== rootPath) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => void load(), REFRESH_DELAY_MS)
    })
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      unsubscribe()
    }
  }, [rootPath, notePath])

  return rootPath ? items : null
}

function splitPath(relativePath: string): { title: string; folder: string } {
  const slash = relativePath.lastIndexOf('/')
  const name = relativePath.slice(slash + 1)
  return {
    title: name.replace(/\.md$/i, ''),
    folder: slash < 0 ? '' : relativePath.slice(0, slash)
  }
}

interface BacklinksSectionProps {
  /** Absolute path of the open note. */
  notePath: string
}

export function BacklinksSection({ notePath }: BacklinksSectionProps): ReactElement | null {
  const items = useBacklinks(notePath)
  const [expanded, setExpanded] = useState(true)
  const setFileOpenIntent = useWorkspaceStore((s) => s.setFileOpenIntent)

  const open = useCallback(
    (item: BacklinkItem, mode: 'preview' | 'pin') => {
      const { title, folder } = splitPath(item.relativePath)
      setFileOpenIntent({
        fileId: item.sourcePath,
        fileName: `${title}.md`,
        parentName: folder.split('/').pop() ?? '',
        mode
      })
    },
    [setFileOpenIntent]
  )

  if (items === null) return null

  return (
    <section
      aria-label="Backlinks"
      className="mx-8 mb-10 mt-4 border-t border-[var(--color-border-subtle)] pt-3"
      contentEditable={false}
    >
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        className="flex h-7 items-center gap-1 rounded-md pr-2 text-xs font-medium text-muted-text transition-colors hover:text-neutral-ink"
      >
        <ChevronRight
          size={14}
          className={cn('shrink-0 transition-transform', expanded && 'rotate-90')}
        />
        <span>Backlinks</span>
        <span className="tabular-nums text-[var(--color-text-tertiary)]">{items.length}</span>
      </button>

      {expanded &&
        (items.length === 0 ? (
          <p className="px-5 py-1.5 text-xs text-[var(--color-text-tertiary)]">No backlinks yet</p>
        ) : (
          <ul className="mt-1 flex flex-col gap-0.5">
            {items.map((item) => {
              const { title, folder } = splitPath(item.relativePath)
              return (
                <li key={item.sourcePath}>
                  <button
                    type="button"
                    title={item.relativePath}
                    onClick={() => open(item, 'preview')}
                    onDoubleClick={() => open(item, 'pin')}
                    className="flex w-full flex-col gap-0.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-surface-overlay"
                  >
                    <span className="flex min-w-0 items-baseline gap-2">
                      <span className="truncate text-sm text-neutral-ink">{title}</span>
                      {folder && (
                        <span className="truncate text-xs text-[var(--color-text-tertiary)]">
                          {folder}
                        </span>
                      )}
                    </span>
                    {item.snippets.slice(0, 3).map((snippet) => (
                      <span
                        key={snippet.line}
                        className="line-clamp-2 text-xs leading-5 text-muted-text"
                      >
                        {snippet.text || `Line ${snippet.line}`}
                      </span>
                    ))}
                  </button>
                </li>
              )
            })}
          </ul>
        ))}
    </section>
  )
}
