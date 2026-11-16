// Notes that link to this note. The count sits in the file header (TitleBar)
// and the full list sits under the note body. Both read from the backlink index in main
// each time the note is shown or the index changes; nothing is stored in the
// note itself.

import { useCallback, useEffect, useRef, useState, type ReactElement, type RefObject } from 'react'
import { ChevronRight } from 'lucide-react'
import type { BacklinkItem } from '@shared/types'
import { cn } from '@renderer/lib/utils'
import { useWorkspaceStore } from '@renderer/features/explorer/stores/workspaceStore'
import { useBacklinksUpdating } from '../../stores/backlinksStatusStore'

const REFRESH_DELAY_MS = 200

function useBacklinks(notePath: string | null): BacklinkItem[] | null {
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  // Tagged with the note it belongs to, so switching notes never shows the old list.
  const [loaded, setLoaded] = useState<{ notePath: string; items: BacklinkItem[] } | null>(null)

  useEffect(() => {
    if (!rootPath || !notePath) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const load = async (): Promise<void> => {
      const result = await window.api.backlinksGet(rootPath, notePath)
      if (!cancelled && result.success) setLoaded({ notePath, items: result.items })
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

  if (!rootPath || !notePath || loaded?.notePath !== notePath) return null
  return loaded.items
}

/** Scrolls after the next frame, once a just-expanded element has its height. */
export function scrollIntoViewNextFrame(ref: RefObject<HTMLElement | null>): void {
  requestAnimationFrame(() => {
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

export interface NoteBacklinks {
  items: BacklinkItem[] | null
  expanded: boolean
  setExpanded: (update: (value: boolean) => boolean) => void
  sectionRef: RefObject<HTMLElement | null>
  /** Expands the list and scrolls it into view. */
  reveal: () => void
}

/**
 * Shared state for the header count and the section of one note. Pass null for
 * tabs that are not Markdown notes; nothing is loaded then.
 */
export function useNoteBacklinks(notePath: string | null): NoteBacklinks {
  const items = useBacklinks(notePath)
  const [expanded, setExpanded] = useState(true)
  const sectionRef = useRef<HTMLElement | null>(null)

  const reveal = useCallback(() => {
    setExpanded(() => true)
    scrollIntoViewNextFrame(sectionRef)
  }, [])

  return { items, expanded, setExpanded, sectionRef, reveal }
}

function splitPath(relativePath: string): { title: string; folder: string } {
  const slash = relativePath.lastIndexOf('/')
  const name = relativePath.slice(slash + 1)
  return {
    title: name.replace(/\.md$/i, ''),
    folder: slash < 0 ? '' : relativePath.slice(0, slash)
  }
}

interface BacklinksProps {
  backlinks: NoteBacklinks
}

export function BacklinksSection({ backlinks }: BacklinksProps): ReactElement | null {
  const { items, expanded, setExpanded, sectionRef } = backlinks
  const setFileOpenIntent = useWorkspaceStore((s) => s.setFileOpenIntent)
  const rootPath = useWorkspaceStore((s) => s.rootPath)
  const updating = useBacklinksUpdating(rootPath)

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

  if (items === null) {
    // The lookup waits behind the reconcile; say so instead of showing nothing.
    if (!updating) return null
    return (
      <section
        aria-label="Backlinks"
        className="mx-8 mb-10 mt-4 border-t border-[var(--color-border-subtle)] pt-3"
        contentEditable={false}
      >
        <p className="flex h-7 items-center gap-2 pl-5 text-xs font-medium text-muted-text">
          <span>Backlinks</span>
          <span className="font-normal text-[var(--color-text-tertiary)]">Updating…</span>
        </p>
      </section>
    )
  }

  return (
    <section
      ref={sectionRef}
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
        {updating && (
          <span className="font-normal text-[var(--color-text-tertiary)]">Updating…</span>
        )}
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
