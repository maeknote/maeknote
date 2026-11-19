import { createContext, useContext } from 'react'

export const PaneViewContext = createContext<string | null>(null)
export function usePaneViewKey(documentId: string): string {
  const paneId = useContext(PaneViewContext)
  return paneId ?? documentId
}

export const paneSelections = new Map<string, { from: number; to: number }>()
