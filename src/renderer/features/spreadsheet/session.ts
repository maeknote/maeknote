import type { ColumnFilter } from './filtering'
import { useSyncExternalStore } from 'react'
import { parseCsv, serializeCsv } from './csv-codec'
import { CalculationEngine } from './calculation'
import { SheetHistory } from './history'
import { validateChange, patchCells } from './operations'
import { singleSelection, type CellPosition, type SelectionModel } from './selection'
import { CSV_LIMITS, type SpreadsheetDocument } from './model'

let tabAdapter = {
  pin: (_path: string): void => {},
  update: (_path: string, _raw: string): void => {},
  saved: (_path: string, _raw: string): void => {}
}
export function configureSheetTabs(adapter: typeof tabAdapter): void {
  tabAdapter = adapter
}

export interface SheetView {
  filters: Record<number, ColumnFilter>
  header: boolean
  frozenRows: number
  frozenColumns: number
  widths: Record<number, number>
}
export class SheetSession {
  document: SpreadsheetDocument
  readonlyReason: string | null
  selection: SelectionModel = singleSelection({ rowIdx: 0, colIdx: 0 })
  draft: (CellPosition & { value: string }) | null = null
  composing = false
  error: string | null = null
  conflict = false
  pendingSaveContent: string | null = null
  saved: string
  raw: string
  scrollTop = 0
  scrollLeft = 0
  version = 0
  revision = 0
  input: 'cell' | 'formula' = 'cell'
  sourceBytes?: ArrayBuffer
  readonly history = new SheetHistory()
  readonly engine = new CalculationEngine()
  view: SheetView
  private listeners = new Set<() => void>()
  private timer?: ReturnType<typeof setTimeout>
  private saving: Promise<boolean> | null = null
  private hash: Promise<string>
  constructor(
    public path: string,
    raw: string,
    invalidEncoding = false
  ) {
    const parsed = parseCsv(raw)
    this.document = parsed.document
    this.readonlyReason = invalidEncoding
      ? 'The file is not valid UTF-8. Opened read-only.'
      : parsed.readonlyReason
    this.saved = this.raw = raw
    this.hash = this.digest(raw)
    this.engine.reset(this.document)
    let view: Partial<SheetView> = {}
    try {
      const stored = JSON.parse(localStorage.getItem(`csv-view:${path}`) ?? '{}')
      view = stored && typeof stored === 'object' ? stored : {}
    } catch {
      /* Use defaults when storage is unavailable. */
    }
    const filters: SheetView['filters'] = {}
    for (const [key, value] of Object.entries(view.filters ?? {})) {
      const column = Number(key)
      if (
        Number.isInteger(column) &&
        column >= 0 &&
        column < 200 &&
        value &&
        typeof value.text === 'string' &&
        (value.mode === 'value' || value.mode === 'contains')
      )
        filters[column] = {
          ...value,
          values: Array.isArray(value.values)
            ? value.values.filter((item) => typeof item === 'string')
            : undefined
        }
    }
    this.view = {
      filters,
      header: view.header === true,
      frozenRows: Math.max(0, Math.min(this.document.rows.length, Number(view.frozenRows) || 0)),
      frozenColumns: Math.max(
        0,
        Math.min(this.document.columnCount, Number(view.frozenColumns) || 0)
      ),
      widths: view.widths ?? {}
    }
  }
  private async digest(raw: string): Promise<string> {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))
    return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
  }
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  getVersion = (): number => this.version
  emit(): void {
    this.version++
    this.listeners.forEach((listener) => listener())
  }
  /** Unsaved edits or a save in progress: the view must stay mounted. */
  get busy(): boolean {
    return this.dirty || this.saving !== null || this.pendingSaveContent !== null
  }
  get dirty(): boolean {
    return (
      this.raw !== this.saved ||
      (!!this.draft &&
        this.draft.value !==
          (this.document.rows[this.draft.rowIdx]?.cells[this.draft.colIdx] ?? ''))
    )
  }
  updateView(patch: Partial<SheetView>): void {
    this.view = { ...this.view, ...patch }
    try {
      localStorage.setItem(`csv-view:${this.path}`, JSON.stringify(this.view))
    } catch {
      /* Editing works without UI persistence. */
    }
    this.emit()
  }
  private schedule(): void {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      if (!this.composing && !this.conflict) void this.save()
    }, 1500)
  }
  setDraft(position: CellPosition, value: string): void {
    this.draft = { ...position, value }
    this.error = null
    tabAdapter.pin(this.path)
    tabAdapter.update(this.path, this.raw)
    this.schedule()
    this.emit()
  }
  flush(): boolean {
    if (!this.draft) return true
    if (this.composing) {
      this.error = 'Finish text composition before saving.'
      this.emit()
      return false
    }
    const { rowIdx, colIdx, value } = this.draft
    try {
      if (!this.change(patchCells(this.document, [{ rowIdx, colIdx, value }]), 'Edit cell'))
        return false
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Invalid cell value'
      this.emit()
      return false
    }
    this.draft = null
    this.emit()
    return true
  }
  change(next: SpreadsheetDocument, label: string, view?: SheetView): boolean {
    if (this.readonlyReason) return false
    const error = validateChange(next)
    if (error) {
      this.error = error
      this.emit()
      return false
    }
    const raw = serializeCsv(next)
    if (raw === serializeCsv(this.document)) return true
    const changedKeys = view
      ? (Object.keys(view) as Array<keyof SheetView>).filter(
          (key) => JSON.stringify(this.view[key]) !== JSON.stringify(view[key])
        )
      : []
    const viewBefore = changedKeys.length
      ? Object.fromEntries(changedKeys.map((key) => [key, this.view[key]]))
      : undefined
    const viewAfter = changedKeys.length
      ? Object.fromEntries(changedKeys.map((key) => [key, view![key]]))
      : undefined
    this.history.push({
      before: this.document,
      after: next,
      label,
      viewBefore,
      viewAfter
    })
    this.apply(next)
    if (view) this.updateView(view)
    return true
  }
  private apply(next: SpreadsheetDocument): void {
    this.revision++
    this.document = next
    this.raw = serializeCsv(next)
    this.error = null
    this.engine.reset(next)
    tabAdapter.update(this.path, this.raw)
    this.schedule()
    this.emit()
  }
  undo(redo = false): void {
    if (!this.flush()) return
    const entry = redo ? this.history.redo() : this.history.undo()
    if (!entry) return
    this.apply(redo ? entry.after : entry.before)
    const view = redo ? entry.viewAfter : entry.viewBefore
    if (view) this.updateView(view as unknown as SheetView)
  }
  save = async (): Promise<boolean> => {
    if (!this.flush()) return false
    if (this.saving) {
      const ok = await this.saving
      return ok ? this.save() : false
    }
    if (this.raw === this.saved) return true
    if (this.readonlyReason || this.conflict) return false
    const content = this.raw
    this.pendingSaveContent = content
    this.saving = (async () => {
      try {
        const result = await window.api.writeCsv({
          filePath: this.path,
          content,
          expectedHash: await this.hash
        })
        if (!result.success) {
          this.error = result.error
          this.conflict = result.conflict === true
          return false
        }
        this.hash = Promise.resolve(result.hash)
        this.saved = content
        tabAdapter.saved(this.path, content)
        return true
      } catch (error) {
        this.error = error instanceof Error ? error.message : 'Failed to save CSV'
        return false
      } finally {
        this.saving = null
        this.pendingSaveContent = null
        this.emit()
      }
    })()
    return this.saving
  }
  discard(): void {
    this.draft = null
    this.composing = false
    this.raw = this.saved
    this.document = parseCsv(this.saved).document
    this.engine.reset(this.document)
    this.history.clear()
    this.conflict = false
    this.error = null
    tabAdapter.update(this.path, this.raw)
    this.emit()
  }
  dispose(): void {
    clearTimeout(this.timer)
    this.engine.dispose()
    this.history.clear()
    this.listeners.clear()
  }
}
const sessions = new Map<string, SheetSession>()
const sourceVersions = new Map<string, WeakSet<ArrayBuffer>>()
export function openSheet(path: string, bytes: ArrayBuffer): SheetSession {
  let session = sessions.get(path)
  const seen = sourceVersions.get(path) ?? new WeakSet<ArrayBuffer>()
  sourceVersions.set(path, seen)
  if (session && seen.has(bytes)) return session
  seen.add(bytes)
  if (session && session.sourceBytes !== bytes) {
    const incoming = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
    session.sourceBytes = bytes
    if (incoming !== session.saved && incoming !== session.pendingSaveContent) {
      if (session.dirty) {
        session.conflict = true
        session.error = 'The CSV changed on disk. Your local draft is preserved.'
        queueMicrotask(() => session?.emit())
      } else {
        session.dispose()
        sessions.delete(path)
        session = undefined
      }
    }
  }
  if (!session) {
    let raw: string,
      invalid = false
    try {
      raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    } catch {
      raw = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
      invalid = true
    }
    session = new SheetSession(path, raw, invalid)
    session.sourceBytes = bytes
    sessions.set(path, session)
  }
  return session
}
export function useSheet(session: SheetSession): SheetSession {
  useSyncExternalStore(session.subscribe, session.getVersion)
  return session
}
export function hasCsvSession(path: string): boolean {
  return sessions.has(path)
}
export function isCsvBusy(path: string): boolean {
  return sessions.get(path)?.busy ?? false
}
export function isCsvDirty(path: string): boolean {
  return sessions.get(path)?.dirty ?? false
}
export async function flushCsv(prefix?: string): Promise<boolean> {
  for (const [path, session] of sessions)
    if (!prefix || path === prefix || path.startsWith(`${prefix}/`))
      while (session.dirty) if (!(await session.save())) return false
  return true
}
export async function closeCsv(path: string): Promise<boolean> {
  const session = sessions.get(path)
  if (!session) return true
  while (session.dirty) if (!(await session.save())) return false
  session.dispose()
  sessions.delete(path)
  sourceVersions.delete(path)
  return true
}
export function rebaseCsv(oldPrefix: string, newPrefix: string): void {
  for (const [path, session] of [...sessions])
    if (path === oldPrefix || path.startsWith(`${oldPrefix}/`)) {
      const next = newPrefix + path.slice(oldPrefix.length)
      sessions.delete(path)
      const sources = sourceVersions.get(path)
      if (sources) {
        sourceVersions.set(next, sources)
        sourceVersions.delete(path)
      }
      session.path = next
      sessions.set(next, session)
      session.updateView({})
    }
}
export async function reloadCsv(path: string): Promise<boolean> {
  const result = await window.api.readPreviewSource(path, 'csv')
  if (!result.success) return false
  sessions.get(path)?.dispose()
  sessions.delete(path)
  const session = openSheet(path, result.bytes)
  if (result.size > CSV_LIMITS.bytes)
    session.readonlyReason = 'CSV exceeds the 5 MiB editing limit. Partial read-only preview.'
  return true
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (event) => {
    if (![...sessions.values()].some((session) => session.dirty)) return
    event.preventDefault()
    event.returnValue = ''
    void flushCsv().then((ok) => {
      if (ok) window.close()
    })
  })
  window.addEventListener('blur', () => {
    void flushCsv()
  })
}
