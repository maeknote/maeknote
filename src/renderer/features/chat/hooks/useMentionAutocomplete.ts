import { useState, useCallback, useMemo } from 'react'
import type { FileNode } from '@shared/types'
import {
  getChatAttachmentValidationMessage,
  isChatAttachmentExtensionAllowed
} from '@shared/chat-attachment-policy'
import { useToast } from '@renderer/shared/components'
import { useWorkspaceStore } from '../../explorer/stores/workspaceStore'
import { useFileContextStore } from '../stores/fileContextStore'
import { getCaretPosition } from '../utils/textareaCaret'

interface UseMentionAutocompleteOptions {
  inputValue: string
  setInputValue: (value: string) => void
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
}

export interface UseMentionAutocompleteReturn {
  isOpen: boolean
  query: string
  position: { x: number; y: number } | null
  focusedIndex: number
  filteredFiles: FileNode[]
  onSelect: (file: FileNode) => void
  onClose: () => void
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => boolean
  onInputChange: (value: string) => void
}

export function useMentionAutocomplete({
  inputValue,
  setInputValue,
  textareaRef
}: UseMentionAutocompleteOptions): UseMentionAutocompleteReturn {
  const { showToast } = useToast()
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const [focusedIndex, setFocusedIndex] = useState(0)
  const [mentionStart, setMentionStart] = useState<number>(-1)

  const files = useWorkspaceStore((s) => s.files)

  const filteredFiles = useMemo(() => {
    if (!isOpen) return []
    const allFiles = files.filter((f) => !f.isDir)
    if (!query.trim()) return allFiles.slice(0, 50)
    const q = query.toLowerCase()
    return allFiles.filter((f) => f.name.toLowerCase().includes(q)).slice(0, 50)
  }, [files, query, isOpen])

  const onClose = useCallback(() => {
    setIsOpen(false)
    setQuery('')
    setPosition(null)
    setFocusedIndex(0)
    setMentionStart(-1)
  }, [])

  const onSelect = useCallback(
    async (file: FileNode) => {
      if (!isChatAttachmentExtensionAllowed(file.name)) {
        showToast(getChatAttachmentValidationMessage('UNSUPPORTED_FILE_TYPE'), 'info')
        onClose()
        return
      }

      const result = await window.api.chatReadAttachment(file.id)
      if (!result.success) {
        showToast(result.error, result.code === 'UNSUPPORTED_FILE_TYPE' ? 'info' : 'error')
        onClose()
        return
      }

      useFileContextStore
        .getState()
        .addFileAttachment(result.filePath, result.fileName, result.content)

      // Replace @query with @filename in the input
      if (mentionStart >= 0) {
        const textarea = textareaRef.current
        const cursorPos = textarea?.selectionStart ?? inputValue.length
        const before = inputValue.slice(0, mentionStart)
        const after = inputValue.slice(cursorPos)
        const newValue = `${before}@${file.name} ${after}`
        setInputValue(newValue)

        // Restore cursor position after the inserted text
        requestAnimationFrame(() => {
          const pos = mentionStart + file.name.length + 2 // @name + space
          textarea?.setSelectionRange(pos, pos)
          textarea?.focus()
        })
      }

      onClose()
    },
    [mentionStart, inputValue, setInputValue, textareaRef, onClose, showToast]
  )

  const onInputChange = useCallback(
    (value: string) => {
      const textarea = textareaRef.current
      if (!textarea) return

      // Use requestAnimationFrame to read selectionStart after React update
      requestAnimationFrame(() => {
        const cursorPos = textarea.selectionStart ?? value.length

        // Find @ trigger: look backwards from cursor
        let atIndex = -1
        for (let i = cursorPos - 1; i >= 0; i--) {
          const ch = value[i]
          if (ch === '@') {
            // Check char before @ is whitespace or start of string
            if (i === 0 || /\s/.test(value[i - 1])) {
              atIndex = i
            }
            break
          }
          if (/\s/.test(ch)) break
        }

        if (atIndex >= 0) {
          const q = value.slice(atIndex + 1, cursorPos)
          setQuery(q)
          setMentionStart(atIndex)
          setFocusedIndex(0)

          if (!isOpen) {
            const pos = getCaretPosition(textarea)
            setPosition(pos)
            setIsOpen(true)
          }
        } else if (isOpen) {
          onClose()
        }
      })
    },
    [textareaRef, isOpen, onClose]
  )

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>): boolean => {
      if (!isOpen) return false

      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault()
          setFocusedIndex((i) => Math.min(i + 1, filteredFiles.length - 1))
          return true

        case 'ArrowUp':
          e.preventDefault()
          setFocusedIndex((i) => Math.max(i - 1, 0))
          return true

        case 'Enter':
        case 'Tab':
          if (filteredFiles.length > 0) {
            e.preventDefault()
            onSelect(filteredFiles[focusedIndex])
            return true
          }
          return false

        case 'Escape':
          e.preventDefault()
          onClose()
          return true

        default:
          return false
      }
    },
    [isOpen, filteredFiles, focusedIndex, onSelect, onClose]
  )

  return {
    isOpen,
    query,
    position,
    focusedIndex,
    filteredFiles,
    onSelect,
    onClose,
    onKeyDown,
    onInputChange
  }
}
