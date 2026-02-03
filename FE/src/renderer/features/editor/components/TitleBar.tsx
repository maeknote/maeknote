import { useState, useCallback, useEffect, useRef, type KeyboardEvent } from 'react'
import { getDisplayName, toFileName } from '../utils/displayName'
import type { TabItem } from '../types'

interface TitleBarProps {
  tab: TabItem
  onRename: (newFileName: string) => Promise<void>
}

export function TitleBar({ tab, onRename }: TitleBarProps) {
  const displayName = getDisplayName(tab.name)
  const [title, setTitle] = useState(displayName)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  // Sync local state when tab changes (e.g. switching tabs)
  useEffect(() => {
    setTitle(getDisplayName(tab.name))
  }, [tab.name])

  const handleSubmit = useCallback(async () => {
    const trimmed = title.trim()

    // Empty or unchanged → revert
    if (!trimmed || trimmed === displayName) {
      setTitle(displayName)
      return
    }

    const newFileName = toFileName(trimmed, tab.name)

    setIsSubmitting(true)
    try {
      await onRename(newFileName)
    } catch {
      // Revert on error
      setTitle(displayName)
    } finally {
      setIsSubmitting(false)
    }
  }, [title, displayName, tab.name, onRename])

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        inputRef.current?.blur()
      } else if (e.key === 'Escape') {
        setTitle(displayName)
        inputRef.current?.blur()
      }
    },
    [displayName]
  )

  return (
    <div className="px-8 pt-6 shrink-0">
      <input
        ref={inputRef}
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={handleSubmit}
        onKeyDown={handleKeyDown}
        disabled={isSubmitting}
        spellCheck={false}
        className="w-full text-3xl font-bold text-neutral-ink bg-transparent placeholder:text-muted-text disabled:opacity-50 caret-neutral-ink"
        style={{ outline: 'none', boxShadow: 'none' }}
        placeholder="Untitled"
      />
    </div>
  )
}
