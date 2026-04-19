// Cell - Renders + edits a single database cell based on its column type.
//
// Kept as a single file with an internal switch to avoid creating 8 tiny cell components.
// Each type has its own inline edit affordance; blur / Enter commits the value.

import type { ReactElement } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { cn } from '@renderer/lib/utils'
import { useDismissible } from '@renderer/shared/hooks'
import type { DatabaseColumnSchema, DatabaseDateRangeValue } from '@shared/types'
import {
  coerceBoolean,
  coerceDateString,
  coerceList,
  coerceNumber,
  coerceText,
  formatDisplay,
  parseDateRange
} from '../utils/cellFormat'

interface CellProps {
  column: DatabaseColumnSchema
  value: unknown
  onCommit: (nextValue: unknown) => void
  /**
   * Adds a new option to the column's `options` array (select / multi-select only).
   * Wired by the table view so users can create new options inline from the cell editor.
   */
  onAddOption?: (newOption: string) => void
}

const INPUT_CLASS =
  'w-full h-full px-2 text-sm text-neutral-ink bg-[var(--color-input-bg)] border border-[var(--color-input-border-focus)] outline-none rounded-sm placeholder:text-muted-text'
const READ_CLASS = 'w-full h-full px-3 py-1.5 text-sm text-neutral-ink truncate'
const READ_CLASS_WRAP =
  'w-full h-full px-3 py-1.5 text-sm text-neutral-ink whitespace-pre-wrap break-words'

/** Render a small read-only chip used by multi-select cell display. */
function ChipBadge({ label }: { label: string }): ReactElement {
  return (
    <span className="inline-flex max-w-full items-center rounded-full bg-surface-overlay px-2 py-0.5 text-[11px] text-neutral-ink">
      <span className="truncate">{label}</span>
    </span>
  )
}

export function Cell({ column, value, onCommit, onAddOption }: CellProps): ReactElement {
  const [isEditing, setIsEditing] = useState(false)
  const startEdit = useCallback(() => {
    setIsEditing(true)
  }, [])

  // Boolean cells render a real checkbox instead of going through edit mode.
  if (column.type === 'boolean') {
    return (
      <div className="flex h-full items-center justify-center">
        <input
          type="checkbox"
          checked={coerceBoolean(value)}
          onChange={(e) => onCommit(e.target.checked)}
          className="h-4 w-4 cursor-pointer accent-maek-red"
          aria-label={column.name}
        />
      </div>
    )
  }

  // Multi-select read mode renders each option as a small chip rather than a
  // joined comma-separated string. Editing still goes through MultiSelectEditor.
  if (column.type === 'multi-select' && !isEditing) {
    const items = coerceList(value)
    return (
      <button
        type="button"
        onClick={startEdit}
        className={cn(
          'flex h-full w-full flex-wrap items-center gap-1 px-3 py-1.5 text-left',
          'hover:bg-surface-overlay/60 transition-colors',
          items.length === 0 && 'text-muted-text/50'
        )}
      >
        {items.length === 0 ? (
          <span className="text-sm">—</span>
        ) : (
          items.map((item) => <ChipBadge key={item} label={item} />)
        )}
      </button>
    )
  }

  if (!isEditing) {
    const display = formatDisplay(column, value)
    // Text cells preserve newlines and wrap long content. Other types stay
    // single-line + truncated so dates / numbers / chips don't grow rows.
    const readClass = column.type === 'text' ? READ_CLASS_WRAP : READ_CLASS
    return (
      <button
        type="button"
        onClick={startEdit}
        className={cn(
          readClass,
          'text-left hover:bg-surface-overlay/60 transition-colors',
          display === '' && 'text-muted-text/50'
        )}
      >
        {display === '' ? '—' : display}
      </button>
    )
  }

  switch (column.type) {
    case 'number':
      return <NumberEditor value={value} onCommit={onCommit} close={() => setIsEditing(false)} />
    case 'date':
      return <DateEditor value={value} onCommit={onCommit} close={() => setIsEditing(false)} />
    case 'date-range':
      return <DateRangeEditor value={value} onCommit={onCommit} close={() => setIsEditing(false)} />
    case 'select':
      return (
        <SelectEditor
          column={column}
          value={value}
          onCommit={onCommit}
          onAddOption={onAddOption}
          close={() => setIsEditing(false)}
        />
      )
    case 'multi-select':
      return (
        <MultiSelectEditor
          column={column}
          value={value}
          onCommit={onCommit}
          onAddOption={onAddOption}
          close={() => setIsEditing(false)}
        />
      )
    case 'list':
      return <ListEditor value={value} onCommit={onCommit} close={() => setIsEditing(false)} />
    default:
      return <TextEditor value={value} onCommit={onCommit} close={() => setIsEditing(false)} />
  }
}

// ========================================
// Editor variants
// ========================================

interface EditorProps {
  value: unknown
  onCommit: (next: unknown) => void
  close: () => void
}

interface ColumnEditorProps extends EditorProps {
  column: DatabaseColumnSchema
  /** Optional: add a brand-new option to the column when used inside select/multi-select */
  onAddOption?: (newOption: string) => void
}

function TextEditor({ value, onCommit, close }: EditorProps): ReactElement {
  const [draft, setDraft] = useState(coerceText(value))
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  // Auto-grow: match the textarea height to its content on every keystroke
  // so the row expands as the user adds new lines.
  const resize = useCallback(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.focus()
    // Place caret at the end so editing existing content doesn't reset position.
    el.setSelectionRange(el.value.length, el.value.length)
    resize()
  }, [resize])

  const commit = (): void => {
    onCommit(draft)
    close()
  }

  return (
    <textarea
      ref={textareaRef}
      rows={1}
      className={cn(
        INPUT_CLASS,
        'min-h-9 py-1.5 resize-none whitespace-pre-wrap break-words leading-5 overflow-hidden'
      )}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value)
        resize()
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        // Cmd/Ctrl+Enter commits; bare Enter inserts a newline so multi-line
        // text input feels natural. Escape cancels without committing.
        // Skip the commit shortcut while an IME composition is in progress.
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
          e.preventDefault()
          commit()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          close()
        }
      }}
    />
  )
}

function NumberEditor({ value, onCommit, close }: EditorProps): ReactElement {
  const initial = coerceNumber(value)
  const [draft, setDraft] = useState(initial === null ? '' : String(initial))
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => inputRef.current?.focus(), [])

  const commit = (): void => {
    if (draft.trim() === '') {
      onCommit(null)
    } else {
      const n = Number(draft)
      onCommit(Number.isFinite(n) ? n : null)
    }
    close()
  }

  return (
    <input
      ref={inputRef}
      type="number"
      className={INPUT_CLASS}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        // Skip Enter while an IME composition is in progress so the final
        // composed character isn't dropped.
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) commit()
        else if (e.key === 'Escape') close()
      }}
    />
  )
}

function DateEditor({ value, onCommit, close }: EditorProps): ReactElement {
  const [draft, setDraft] = useState(coerceDateString(value))
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => inputRef.current?.focus(), [])

  const commit = (): void => {
    onCommit(draft || '')
    close()
  }

  return (
    <input
      ref={inputRef}
      type="date"
      className={INPUT_CLASS}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        // Skip Enter while an IME composition is in progress so the final
        // composed character isn't dropped.
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) commit()
        else if (e.key === 'Escape') close()
      }}
    />
  )
}

function DateRangeEditor({ value, onCommit, close }: EditorProps): ReactElement {
  const initial = parseDateRange(value)
  const [start, setStart] = useState(initial.start ?? '')
  const [end, setEnd] = useState(initial.end ?? '')

  const commit = (): void => {
    const next: DatabaseDateRangeValue = {
      start: start.trim() === '' ? null : start,
      end: end.trim() === '' ? null : end
    }
    onCommit(next)
    close()
  }

  const rangeInputClass =
    'flex-1 h-full px-1.5 text-xs text-neutral-ink bg-[var(--color-input-bg)] border border-[var(--color-input-border-focus)] outline-none rounded-sm'

  return (
    <div className="flex h-full items-center gap-1 px-1">
      <input
        type="date"
        className={rangeInputClass}
        value={start}
        onChange={(e) => setStart(e.target.value)}
      />
      <span className="text-xs text-muted-text">→</span>
      <input
        type="date"
        className={rangeInputClass}
        value={end}
        onChange={(e) => setEnd(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) commit()
          else if (e.key === 'Escape') close()
        }}
      />
    </div>
  )
}

// Shared "Add option" input row used by both single + multi select popovers.
interface AddOptionRowProps {
  onAdd: (newOption: string) => void
  existing: string[]
}

function AddOptionRow({ onAdd, existing }: AddOptionRowProps): ReactElement {
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const submit = (): void => {
    const trimmed = draft.trim()
    if (trimmed === '' || existing.includes(trimmed)) {
      setDraft('')
      return
    }
    onAdd(trimmed)
    setDraft('')
  }

  return (
    <div className="mt-1 flex items-center gap-1 border-t border-[var(--glass-border)] pt-2">
      <input
        ref={inputRef}
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          // Skip Enter while an IME composition is in progress so the final
          // composed character isn't dropped.
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            submit()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            setDraft('')
          }
        }}
        placeholder="Add option…"
        spellCheck={false}
        className="flex-1 min-w-0 rounded-md border border-[var(--color-input-border)] bg-[var(--color-input-bg)] px-2 py-1 text-xs text-neutral-ink placeholder:text-muted-text focus:border-[var(--color-input-border-focus)] focus:outline-none"
      />
      <button
        type="button"
        onClick={submit}
        disabled={draft.trim() === ''}
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-text hover:bg-surface-overlay hover:text-neutral-ink disabled:opacity-30"
        aria-label="Add option"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}

function SelectEditor({
  column,
  value,
  onCommit,
  onAddOption,
  close
}: ColumnEditorProps): ReactElement {
  const options = column.options ?? []
  const current = coerceText(value)
  const popoverRef = useRef<HTMLDivElement>(null)
  const dismissRefs = useMemo(() => [popoverRef], [])
  useDismissible({ isOpen: true, onClose: close, refs: dismissRefs })

  return (
    <div ref={popoverRef} className="glass-surface absolute z-10 min-w-[200px] p-2">
      {/* Clear option */}
      <button
        type="button"
        onClick={() => {
          onCommit('')
          close()
        }}
        className="w-full rounded-md px-2 py-1 text-left text-sm text-muted-text hover:bg-surface-overlay"
      >
        — Clear
      </button>

      {options.length === 0 && (
        <div className="px-2 py-1 text-xs text-muted-text">No options yet</div>
      )}
      {options.map((opt) => (
        <button
          key={opt}
          type="button"
          onClick={() => {
            onCommit(opt)
            close()
          }}
          className={cn(
            'w-full truncate rounded-md px-2 py-1 text-left text-sm hover:bg-surface-overlay',
            current === opt ? 'bg-surface-overlay/70 text-maek-red' : 'text-neutral-ink'
          )}
        >
          {opt}
        </button>
      ))}

      {onAddOption && (
        <AddOptionRow
          existing={options}
          onAdd={(newOption) => {
            onAddOption(newOption)
            onCommit(newOption)
            close()
          }}
        />
      )}
    </div>
  )
}

function MultiSelectEditor({
  column,
  value,
  onCommit,
  onAddOption,
  close
}: ColumnEditorProps): ReactElement {
  const options = column.options ?? []
  const [draft, setDraft] = useState<string[]>(coerceList(value))
  const popoverRef = useRef<HTMLDivElement>(null)
  const dismissRefs = useMemo(() => [popoverRef], [])
  // Outside click commits the pending draft (like blur on other editors).
  // Escape discards the draft (matching TextEditor/NumberEditor behavior).
  const commitAndClose = useCallback(() => {
    onCommit(draft)
    close()
  }, [draft, onCommit, close])
  useDismissible({
    isOpen: true,
    onClose: commitAndClose,
    refs: dismissRefs,
    escapeKey: false
  })
  useDismissible({ isOpen: true, onClose: close, refs: dismissRefs, outsideClick: false })

  const toggle = (opt: string): void => {
    setDraft((prev) => (prev.includes(opt) ? prev.filter((p) => p !== opt) : [...prev, opt]))
  }

  return (
    <div ref={popoverRef} className="glass-surface absolute z-10 min-w-[200px] p-2">
      {options.length === 0 && (
        <div className="px-2 py-1 text-xs text-muted-text">No options yet</div>
      )}
      {options.map((opt) => (
        <label
          key={opt}
          className="flex max-w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm text-neutral-ink hover:bg-surface-overlay"
        >
          <input
            type="checkbox"
            checked={draft.includes(opt)}
            onChange={() => toggle(opt)}
            className="shrink-0"
          />
          <span className="truncate">{opt}</span>
        </label>
      ))}

      {onAddOption && (
        <AddOptionRow
          existing={options}
          onAdd={(newOption) => {
            onAddOption(newOption)
            // Auto-include the brand new option in the current selection.
            setDraft((prev) => (prev.includes(newOption) ? prev : [...prev, newOption]))
          }}
        />
      )}

      <div className="mt-1 flex justify-end gap-1 border-t border-[var(--glass-border)] pt-2">
        <button
          type="button"
          className="rounded-md px-2 py-1 text-xs text-muted-text hover:bg-surface-overlay hover:text-neutral-ink"
          onClick={() => close()}
        >
          Cancel
        </button>
        <button
          type="button"
          className="rounded-md bg-maek-red/10 px-2 py-1 text-xs font-medium text-maek-red hover:bg-maek-red/20"
          onClick={() => {
            onCommit(draft)
            close()
          }}
        >
          Done
        </button>
      </div>
    </div>
  )
}

function ListEditor({ value, onCommit, close }: EditorProps): ReactElement {
  const [draft, setDraft] = useState(coerceList(value).join(', '))
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => inputRef.current?.focus(), [])

  const commit = (): void => {
    const next = draft
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
    onCommit(next)
    close()
  }

  return (
    <input
      ref={inputRef}
      type="text"
      className={INPUT_CLASS}
      placeholder="Comma-separated"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        // Skip Enter while an IME composition is in progress so the final
        // composed character isn't dropped.
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) commit()
        else if (e.key === 'Escape') close()
      }}
    />
  )
}
