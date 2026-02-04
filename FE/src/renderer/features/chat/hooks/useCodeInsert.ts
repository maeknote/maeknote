import { useCallback } from 'react'

export function useCodeInsert() {
  const insertToEditor = useCallback((code: string, _language?: string) => {
    // Fallback: copy to clipboard
    // TODO: integrate with tabStore + Tiptap editor instance for cursor insertion
    navigator.clipboard.writeText(code)
  }, [])

  return { insertToEditor }
}
