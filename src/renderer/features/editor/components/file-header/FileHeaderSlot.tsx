import { createContext, useContext, type ReactElement, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * Slot API for the shared file header.
 *
 * A pane that renders `FileHeader` provides the header's action container
 * through this context. Format-specific views (PDF zoom, text wrap, HTML
 * navigation, future CSV editing) render their actions with
 * `<FileHeaderActions>` and they appear in the 48px header instead of a second
 * toolbar row. Outside a header (e.g. a standalone preview) the actions render
 * inline so the component still works.
 */
interface FileHeaderSlotValue {
  /** Container element in the header; null until it has mounted. */
  actions: HTMLElement | null
}

const FileHeaderSlotContext = createContext<FileHeaderSlotValue | undefined>(undefined)

export function FileHeaderSlotProvider({
  actions,
  children
}: {
  actions: HTMLElement | null
  children: ReactNode
}): ReactElement {
  return (
    <FileHeaderSlotContext.Provider value={{ actions }}>{children}</FileHeaderSlotContext.Provider>
  )
}

/** True when rendered under a pane that owns a file header. */
export function useHasFileHeader(): boolean {
  return useContext(FileHeaderSlotContext) !== undefined
}

/**
 * Renders `children` into the header's action area (right side, before the
 * built-in actions). Falls back to inline rendering via `fallback` when there
 * is no header.
 */
export function FileHeaderActions({
  children,
  fallback
}: {
  children: ReactNode
  /** Wraps children when there is no header (default: render inline). */
  fallback?: (children: ReactNode) => ReactNode
}): ReactElement | null {
  const slot = useContext(FileHeaderSlotContext)
  if (slot === undefined) return <>{fallback ? fallback(children) : children}</>
  if (!slot.actions) return null
  return createPortal(children, slot.actions)
}
