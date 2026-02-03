import { useState, useCallback, useRef } from 'react'
// Vite raw import for test markdown file
import sampleContent from '../test/sample.md?raw'

export interface UseTestFileResult {
  content: string
  isDirty: boolean
  isSaving: boolean
  handleUpdate: (newContent: string) => void
  handleSave: (content: string) => void
  originalContent: string
}

export function useTestFile(): UseTestFileResult {
  const [content, setContent] = useState(sampleContent)
  const [isDirty, setIsDirty] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const originalContentRef = useRef(sampleContent)

  const handleUpdate = useCallback((newContent: string) => {
    setContent(newContent)
    setIsDirty(newContent !== originalContentRef.current)
  }, [])

  const handleSave = useCallback((contentToSave: string) => {
    setIsSaving(true)

    // Simulate save (in real implementation, this would use IPC)
    console.log('=== Saving file ===')
    console.log('Content:')
    console.log(contentToSave)
    console.log('===================')

    // Update original content reference after save
    originalContentRef.current = contentToSave
    setContent(contentToSave)
    setIsDirty(false)
    setIsSaving(false)
  }, [])

  return {
    content,
    isDirty,
    isSaving,
    handleUpdate,
    handleSave,
    originalContent: originalContentRef.current,
  }
}
