// ColumnHeaderMenu - Dropdown menu for editing a single column.
//
// Sections (in order):
//   1. Name input (always)
//   2. Insert column left/right
//   3. Sort ascending / Sort descending / Clear sort
//   4. Filter trigger → opens a Filter submenu to the right
//   5. Type selector (closes the menu after selection)
//   6. Format trigger → opens a Format submenu to the right (number columns only)
//   7. Options trigger → opens an Options submenu to the right (select / multi-select only)
//   8. Delete column
//
// Format / Options / Filter live in side submenus (separate FloatingMenu instances) so the
// parent menu stays compact and the wider editors don't break the layout.

import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import {
  ArrowDown,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUp,
  Filter,
  List,
  Plus,
  Trash2,
  X,
  XCircle
} from 'lucide-react'
import {
  FloatingMenu,
  MenuItem,
  MenuSeparator,
  type FloatingMenuPosition
} from '@renderer/shared/components'
import type {
  DatabaseColumnSchema,
  DatabaseColumnType,
  DatabaseFilterCondition,
  DatabaseSortRule,
  NumberFormat,
  SortDirection
} from '@shared/types'
import { FilterEditor } from './FilterEditor'

interface ColumnHeaderMenuProps {
  isOpen: boolean
  position: FloatingMenuPosition | null
  column: DatabaseColumnSchema
  /** Current sort rule on this column (if any) — used for ✓ state on menu items. */
  sortRule: DatabaseSortRule | null
  /** Current filter condition on this column (if any) — used to seed FilterEditor. */
  filterCondition: DatabaseFilterCondition | null
  onClose: () => void
  onChangeName: (newName: string) => void | Promise<void>
  onChangeType: (newType: DatabaseColumnType) => void | Promise<void>
  onChangeNumberFormat: (format: NumberFormat) => void | Promise<void>
  onChangeOptions: (options: string[]) => void | Promise<void>
  onInsertLeft: () => void | Promise<void>
  onInsertRight: () => void | Promise<void>
  /**
   * Set (or clear) the sort rule for this column. Passing `null` clears it.
   * The parent decides whether to replace the existing sort or append.
   */
  onSetSort: (direction: SortDirection | null) => void
  /** Upsert the filter condition on this column. */
  onSetFilter: (condition: DatabaseFilterCondition) => void
  /** Remove the existing filter condition on this column. */
  onClearFilter: () => void
  onDelete: () => void | Promise<void>
}

const COLUMN_TYPE_LABELS: Array<{ type: DatabaseColumnType; label: string; badge: string }> = [
  { type: 'text', label: 'Text', badge: 'Aa' },
  { type: 'number', label: 'Number', badge: '#' },
  { type: 'boolean', label: 'Checkbox', badge: '☑' },
  { type: 'date', label: 'Date', badge: '📅' },
  { type: 'date-range', label: 'Date range', badge: '↔' },
  { type: 'select', label: 'Select', badge: '⌄' },
  { type: 'multi-select', label: 'Multi-select', badge: '⌄⌄' },
  { type: 'list', label: 'List', badge: '≡' }
]

const NUMBER_FORMAT_LABELS: Array<{ format: NumberFormat; label: string; sample: string }> = [
  { format: 'plain', label: 'Plain', sample: '1234.5' },
  { format: 'integer', label: 'Integer', sample: '1,234' },
  { format: 'decimal', label: 'Decimal', sample: '1,234.50' },
  { format: 'percent', label: 'Percent', sample: '12.34%' },
  { format: 'currency-usd', label: 'USD', sample: '$1,234.50' },
  { format: 'currency-krw', label: 'KRW', sample: '₩1,234' }
]

type SubmenuKind = 'format' | 'options' | 'filter' | null

export function ColumnHeaderMenu({
  isOpen,
  position,
  column,
  sortRule,
  filterCondition,
  onClose,
  onChangeName,
  onChangeType,
  onChangeNumberFormat,
  onChangeOptions,
  onInsertLeft,
  onInsertRight,
  onSetSort,
  onSetFilter,
  onClearFilter,
  onDelete
}: ColumnHeaderMenuProps): ReactElement {
  // Initial draft comes from the column prop. The parent remounts this component
  // per column (via React `key`), so we never need to sync draft ↔ prop via effect.
  const [nameDraft, setNameDraft] = useState(column.name)
  const inputRef = useRef<HTMLInputElement>(null)

  // Submenu state
  const [submenuKind, setSubmenuKind] = useState<SubmenuKind>(null)
  const [submenuPosition, setSubmenuPosition] = useState<FloatingMenuPosition | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const formatTriggerRef = useRef<HTMLButtonElement>(null)
  const optionsTriggerRef = useRef<HTMLButtonElement>(null)
  const filterTriggerRef = useRef<HTMLButtonElement>(null)
  // Refs to the submenu inner wrappers — passed as `extraDismissRefs` to the
  // parent FloatingMenu so that clicks inside the submenu (which lives in a
  // separate portal) don't dismiss the parent menu.
  const formatSubmenuInnerRef = useRef<HTMLDivElement>(null)
  const optionsSubmenuInnerRef = useRef<HTMLDivElement>(null)
  const filterSubmenuInnerRef = useRef<HTMLDivElement>(null)
  const extraDismissRefs = useMemo(
    () => [formatSubmenuInnerRef, optionsSubmenuInnerRef, filterSubmenuInnerRef],
    []
  )

  // Focus the name input after the FloatingMenu finishes mounting.
  useEffect(() => {
    const handle = requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
    return () => cancelAnimationFrame(handle)
  }, [])

  // Always cancel any pending submenu close timer when this component unmounts.
  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
      }
    }
  }, [])

  const cancelClose = (): void => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }

  const scheduleCloseSubmenu = (): void => {
    cancelClose()
    closeTimerRef.current = window.setTimeout(() => {
      setSubmenuKind(null)
      closeTimerRef.current = null
    }, 200)
  }

  const openSubmenu = (
    kind: 'format' | 'options' | 'filter',
    triggerEl: HTMLElement | null
  ): void => {
    cancelClose()
    if (!triggerEl) return
    const rect = triggerEl.getBoundingClientRect()
    setSubmenuPosition({ x: rect.right + 4, y: rect.top })
    setSubmenuKind(kind)
  }

  const commitName = (): void => {
    const trimmed = nameDraft.trim()
    if (trimmed === '' || trimmed === column.name) {
      setNameDraft(column.name)
      return
    }
    void onChangeName(trimmed)
  }

  const isNumber = column.type === 'number'
  const hasOptions = column.type === 'select' || column.type === 'multi-select'
  const currentFormat = column.numberFormat ?? 'plain'
  const currentFormatSample = NUMBER_FORMAT_LABELS.find((f) => f.format === currentFormat)?.sample

  return (
    <>
      <FloatingMenu
        isOpen={isOpen}
        position={position}
        onClose={onClose}
        minWidth={240}
        extraDismissRefs={extraDismissRefs}
      >
        {/* Name input */}
        <div className="px-2 pt-2 pb-1">
          <input
            ref={inputRef}
            type="text"
            value={nameDraft}
            spellCheck={false}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              // Skip Enter while an IME composition is in progress so the
              // last character (e.g. Korean syllable) isn't dropped.
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                commitName()
                onClose()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                setNameDraft(column.name)
                onClose()
              }
            }}
            className="w-full rounded-md border border-[var(--color-input-border)] bg-[var(--color-input-bg)] px-2 py-1.5 text-sm text-neutral-ink placeholder:text-muted-text focus:border-[var(--color-input-border-focus)] focus:outline-none"
            placeholder="Column name"
          />
        </div>

        <MenuSeparator />

        {/* Insert section */}
        <div onMouseEnter={scheduleCloseSubmenu}>
          <MenuItem
            icon={<ArrowLeftToLine className="w-4 h-4" />}
            label="Insert column left"
            onClick={() => {
              void onInsertLeft()
              onClose()
            }}
          />
          <MenuItem
            icon={<ArrowRightToLine className="w-4 h-4" />}
            label="Insert column right"
            onClick={() => {
              void onInsertRight()
              onClose()
            }}
          />
        </div>

        <MenuSeparator />

        {/* Sort section — direct execution, closes the menu immediately.
            A ✓ on the active direction doubles as the "cancel" affordance
            (click it again to clear) alongside the explicit Clear sort row. */}
        <div onMouseEnter={scheduleCloseSubmenu}>
          <MenuItem
            icon={<ArrowUp className="w-4 h-4" />}
            label="Sort ascending"
            selected={sortRule?.direction === 'asc'}
            shortcut={sortRule?.direction === 'asc' ? '✓' : undefined}
            onClick={() => {
              onSetSort(sortRule?.direction === 'asc' ? null : 'asc')
              onClose()
            }}
          />
          <MenuItem
            icon={<ArrowDown className="w-4 h-4" />}
            label="Sort descending"
            selected={sortRule?.direction === 'desc'}
            shortcut={sortRule?.direction === 'desc' ? '✓' : undefined}
            onClick={() => {
              onSetSort(sortRule?.direction === 'desc' ? null : 'desc')
              onClose()
            }}
          />
          {sortRule && (
            <MenuItem
              icon={<XCircle className="w-4 h-4" />}
              label="Clear sort"
              onClick={() => {
                onSetSort(null)
                onClose()
              }}
            />
          )}
        </div>

        <MenuSeparator />

        {/* Filter trigger — opens the FilterEditor as a right-side submenu. */}
        <MenuItem
          ref={filterTriggerRef}
          icon={<Filter className="w-4 h-4" />}
          label={filterCondition ? 'Edit filter' : 'Filter'}
          shortcut={filterCondition ? '●' : '▶'}
          onMouseEnter={() => openSubmenu('filter', filterTriggerRef.current)}
          onMouseLeave={scheduleCloseSubmenu}
          onClick={() => openSubmenu('filter', filterTriggerRef.current)}
        />

        <MenuSeparator />

        {/* Column-type-specific configuration triggers (Format / Options).
            Both live above the Type list so all "what kind of values does this
            column hold" controls are grouped together. */}
        {isNumber && (
          <MenuItem
            ref={formatTriggerRef}
            icon={
              <span className="inline-flex min-w-4 items-center justify-center text-[10px] font-mono text-muted-text">
                #
              </span>
            }
            label="Format"
            // Sample text lives in the shortcut slot so the label sits on the
            // left and the example sits on the right edge.
            shortcut={currentFormatSample ?? '▶'}
            onMouseEnter={() => openSubmenu('format', formatTriggerRef.current)}
            onMouseLeave={scheduleCloseSubmenu}
            onClick={() => openSubmenu('format', formatTriggerRef.current)}
          />
        )}
        {hasOptions && (
          <MenuItem
            ref={optionsTriggerRef}
            icon={<List className="w-4 h-4" />}
            label="Options"
            shortcut="▶"
            onMouseEnter={() => openSubmenu('options', optionsTriggerRef.current)}
            onMouseLeave={scheduleCloseSubmenu}
            onClick={() => openSubmenu('options', optionsTriggerRef.current)}
          />
        )}
        {(isNumber || hasOptions) && <MenuSeparator />}

        {/* Type section — selecting any type closes the menu */}
        <div
          className="px-3 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-text"
          onMouseEnter={scheduleCloseSubmenu}
        >
          Type
        </div>
        <div onMouseEnter={scheduleCloseSubmenu}>
          {COLUMN_TYPE_LABELS.map((entry) => {
            const isSelected = column.type === entry.type
            return (
              <MenuItem
                key={entry.type}
                icon={
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded bg-surface-overlay px-1 text-[10px] font-semibold text-muted-text">
                    {entry.badge}
                  </span>
                }
                label={entry.label}
                selected={isSelected}
                shortcut={isSelected ? '✓' : undefined}
                onClick={() => {
                  if (!isSelected) void onChangeType(entry.type)
                  onClose()
                }}
              />
            )
          })}
        </div>

        <MenuSeparator />

        <div onMouseEnter={scheduleCloseSubmenu}>
          <MenuItem
            icon={<Trash2 className="w-4 h-4" />}
            label="Delete column"
            destructive
            onClick={() => {
              void onDelete()
              onClose()
            }}
          />
        </div>
      </FloatingMenu>

      {/* Format submenu — selecting a format does NOT close any menu so the
          user can preview multiple formats in a row. The submenu (and parent)
          stay open until the user clicks outside or moves the mouse away. */}
      {submenuKind === 'format' && (
        <FloatingMenu
          isOpen
          position={submenuPosition}
          onClose={() => setSubmenuKind(null)}
          minWidth={260}
        >
          <div
            ref={formatSubmenuInnerRef}
            onMouseEnter={cancelClose}
            onMouseLeave={scheduleCloseSubmenu}
          >
            {NUMBER_FORMAT_LABELS.map((entry) => {
              const isSelected = currentFormat === entry.format
              return (
                <MenuItem
                  key={entry.format}
                  label={entry.label}
                  selected={isSelected}
                  // Sample text lives in the shortcut slot so the label sits on
                  // the left and the example sits on the right edge.
                  shortcut={entry.sample}
                  onClick={() => {
                    if (!isSelected) void onChangeNumberFormat(entry.format)
                  }}
                />
              )
            })}
          </div>
        </FloatingMenu>
      )}

      {/* Filter submenu — edits live incrementally as the user types so
          dismissing the menu persists the current state without a confirm
          click. Clicks inside do not dismiss the parent menu (the inner
          wrapper ref is in extraDismissRefs above). */}
      {submenuKind === 'filter' && (
        <FloatingMenu
          isOpen
          position={submenuPosition}
          onClose={() => setSubmenuKind(null)}
          minWidth={280}
        >
          <div
            ref={filterSubmenuInnerRef}
            onMouseEnter={cancelClose}
            onMouseLeave={scheduleCloseSubmenu}
          >
            <FilterEditor
              column={column}
              condition={filterCondition}
              onChange={onSetFilter}
              onRemove={
                filterCondition
                  ? () => {
                      onClearFilter()
                      setSubmenuKind(null)
                    }
                  : undefined
              }
            />
          </div>
        </FloatingMenu>
      )}

      {/* Options submenu — clicks inside (input, add button, chip removal)
          do NOT close any menu so the user can edit options freely. */}
      {submenuKind === 'options' && (
        <FloatingMenu
          isOpen
          position={submenuPosition}
          onClose={() => setSubmenuKind(null)}
          minWidth={300}
        >
          <div
            ref={optionsSubmenuInnerRef}
            onMouseEnter={cancelClose}
            onMouseLeave={scheduleCloseSubmenu}
          >
            <OptionsEditor
              options={column.options ?? []}
              onChange={(next) => void onChangeOptions(next)}
            />
          </div>
        </FloatingMenu>
      )}
    </>
  )
}

// ========================================
// OptionsEditor — chip list for select / multi-select options
// ========================================

interface OptionsEditorProps {
  options: string[]
  onChange: (next: string[]) => void
}

function OptionsEditor({ options, onChange }: OptionsEditorProps): ReactElement {
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  // Focus the input when the submenu opens (component mounts).
  useEffect(() => {
    const handle = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(handle)
  }, [])

  const addOption = (): void => {
    const trimmed = draft.trim()
    if (trimmed === '' || options.includes(trimmed)) {
      setDraft('')
      return
    }
    onChange([...options, trimmed])
    setDraft('')
  }

  const removeOption = (target: string): void => {
    onChange(options.filter((o) => o !== target))
  }

  return (
    <div className="px-2 pt-2 pb-2">
      <div className="px-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-text">
        Options
      </div>

      {/* Add input — sits at the top so newly added chips appear below it. */}
      <div className="mb-2 flex items-center gap-1">
        <input
          ref={inputRef}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // Skip Enter while an IME composition is in progress so the
            // final composed character isn't dropped.
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              addOption()
            }
          }}
          placeholder="Add option…"
          spellCheck={false}
          className="flex-1 min-w-0 rounded-md border border-[var(--color-input-border)] bg-[var(--color-input-bg)] px-2 py-1.5 text-xs text-neutral-ink placeholder:text-muted-text focus:border-[var(--color-input-border-focus)] focus:outline-none"
        />
        <button
          type="button"
          onClick={addOption}
          disabled={draft.trim() === ''}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-text hover:bg-surface-overlay hover:text-neutral-ink disabled:opacity-30"
          aria-label="Add option"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Existing chips listed one per row, in insertion order, below the input. */}
      {options.length === 0 ? (
        <div className="px-1 text-[11px] text-muted-text">No options yet.</div>
      ) : (
        <div className="flex flex-col gap-1 px-1">
          {options.map((opt) => (
            <div
              key={opt}
              className="flex items-center justify-between gap-2 rounded-md bg-surface-overlay px-2 py-1 text-[11px] text-neutral-ink"
            >
              <span className="truncate">{opt}</span>
              <button
                type="button"
                onClick={() => removeOption(opt)}
                className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-muted-text hover:bg-red-500/20 hover:text-red-500"
                aria-label={`Remove option ${opt}`}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
