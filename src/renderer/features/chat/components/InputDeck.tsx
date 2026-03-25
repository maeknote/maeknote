import { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import { useIsStreaming, useSelectedModel, useChatStore } from '../stores/chatStore'
import {
  useAttachments,
  useAutoIncludeActiveFile,
  useFileContextStore
} from '../stores/fileContextStore'
import { useImageAttachments, useImageAttachmentStore } from '../stores/imageAttachmentStore'
import { useToast } from '@renderer/shared/components'
import { getModelById, ALL_MODELS } from '@shared/ai-models'
import { useAppSettings, useApiKeys } from '../../settings'
import { useChat } from '../hooks/useChat'
import { useAutoResize } from '../hooks/useAutoResize'
import { useMentionAutocomplete } from '../hooks/useMentionAutocomplete'
import { useFiles } from '../../explorer/stores/workspaceStore'
import { AutoResizeTextarea } from './AutoResizeTextarea'
import { UtilityToolbar } from './UtilityToolbar'
import { FileContextChips } from './FileContextChips'
import type { FileAttachment } from '../types'
import { ImagePreviewChips } from './ImagePreviewChips'
import { ModelMenu } from './overlays/ModelMenu'
import { MentionPopover } from './overlays/MentionPopover'

const MENTION_DOUBLE_CLICK_DELAY_MS = 220

export function InputDeck() {
  const [inputValue, setInputValue] = useState('')
  const [modelMenuAnchor, setModelMenuAnchor] = useState<HTMLButtonElement | null>(null)

  const [isDragOver, setIsDragOver] = useState(false)

  const isStreaming = useIsStreaming()
  const selectedModel = useSelectedModel()
  const attachments = useAttachments()
  const autoIncludeActiveFile = useAutoIncludeActiveFile()
  const imageAttachments = useImageAttachments()
  const { sendMessage, stopStreaming } = useChat()
  const { resetHeight } = useAutoResize()
  const { showToast } = useToast()
  const textareaContainerRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const [isCompact, setIsCompact] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const appSettings = useAppSettings()
  const apiKeys = useApiKeys()

  const availableModels = useMemo(
    () =>
      ALL_MODELS.filter((m) => appSettings.enabledModels.includes(m.id) && !!apiKeys[m.providerId]),
    [appSettings.enabledModels, apiKeys]
  )

  const modelDef = getModelById(selectedModel)
  const isModelAvailable = availableModels.some((m) => m.id === selectedModel)

  let selectedModelLabel: string
  let selectedProviderId: string

  if (isModelAvailable && modelDef) {
    selectedModelLabel = modelDef.label
    selectedProviderId = modelDef.providerId
  } else if (availableModels.length > 0) {
    selectedModelLabel = 'Select a model'
    selectedProviderId = ''
  } else {
    selectedModelLabel = 'No models'
    selectedProviderId = ''
  }

  const pendingInlineInsert = useFileContextStore((s) => s.pendingInlineInsert)
  const setAutoIncludeActiveFile = useFileContextStore((s) => s.setAutoIncludeActiveFile)
  const inputValueRef = useRef(inputValue)
  const mentionClickTimeoutRef = useRef<number | null>(null)

  useEffect(() => {
    inputValueRef.current = inputValue
  }, [inputValue])

  useEffect(() => {
    return () => {
      if (mentionClickTimeoutRef.current !== null) {
        window.clearTimeout(mentionClickTimeoutRef.current)
      }
    }
  }, [])

  const mention = useMentionAutocomplete({
    inputValue,
    setInputValue,
    textareaRef
  })

  // Build set of workspace file names for mention highlighting
  const workspaceFiles = useFiles()
  const highlightFileNames = useMemo(
    () => new Set(workspaceFiles.filter((f) => !f.isDir).map((f) => f.name)),
    [workspaceFiles]
  )

  // Insert inline text when a snippet is added via ⌘L or BubbleToolbar
  useEffect(() => {
    if (pendingInlineInsert === null) return
    const text = useFileContextStore.getState().consumePendingInlineInsert()
    if (!text) return

    const textarea = textareaRef.current
    const current = inputValueRef.current
    const focused = document.activeElement === textarea
    const pos = focused && textarea ? textarea.selectionStart : current.length
    const before = current.slice(0, pos)
    const after = current.slice(pos)
    const newValue = `${before}${text}${after}`
    setInputValue(newValue)

    requestAnimationFrame(() => {
      const el = textareaRef.current
      if (!el) return
      el.focus()
      const newPos = pos + text.length
      el.setSelectionRange(newPos, newPos)
    })
  }, [pendingInlineInsert])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => {
      setIsCompact(entry.contentRect.width < 260)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const handleInputChange = useCallback(
    (value: string) => {
      setInputValue(value)
      mention.onInputChange(value)
    },
    [mention]
  )

  const handleImageAttach = useCallback(async () => {
    const result = await window.api.chatOpenImageDialog()
    if (!result.success) {
      if (!result.cancelled) showToast(result.error, 'error')
      return
    }
    const errors = useImageAttachmentStore.getState().addImages(
      result.images.map((img) => ({
        dataUrl: img.dataUrl,
        mimeType: img.mimeType,
        fileName: img.fileName
      }))
    )
    for (const err of errors) {
      showToast(`${err.fileName}: ${err.reason}`, 'error')
    }
  }, [showToast])

  const handlePaste = useCallback(
    (e: React.ClipboardEvent) => {
      const items = e.clipboardData.items
      let hasImage = false
      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        if (item.type.startsWith('image/')) {
          hasImage = true
          const file = item.getAsFile()
          if (!file) continue
          const reader = new FileReader()
          reader.onload = () => {
            const dataUrl = reader.result as string
            const error = useImageAttachmentStore
              .getState()
              .addImage(dataUrl, file.type, file.name || 'pasted-image.png')
            if (error) showToast(`${error.fileName}: ${error.reason}`, 'error')
          }
          reader.readAsDataURL(file)
        }
      }
      if (hasImage) {
        e.preventDefault()
      }
    },
    [showToast]
  )

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(true)
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(false)
  }, [])

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      setIsDragOver(false)
      const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'))
      for (const file of files) {
        const reader = new FileReader()
        reader.onload = () => {
          const dataUrl = reader.result as string
          const error = useImageAttachmentStore.getState().addImage(dataUrl, file.type, file.name)
          if (error) showToast(`${error.fileName}: ${error.reason}`, 'error')
        }
        reader.readAsDataURL(file)
      }
    },
    [showToast]
  )

  const handleSend = useCallback(() => {
    if (!inputValue.trim() && attachments.length === 0 && imageAttachments.length === 0) return
    sendMessage(inputValue)
    setInputValue('')
    resetHeight()
  }, [inputValue, attachments.length, imageAttachments.length, sendMessage, resetHeight])

  const handleStop = useCallback(() => {
    stopStreaming()
  }, [stopStreaming])

  const handleOpenModelMenu = useCallback((anchorEl: HTMLButtonElement) => {
    setModelMenuAnchor(anchorEl)
  }, [])

  const handleCloseModelMenu = useCallback(() => {
    setModelMenuAnchor(null)
  }, [])

  const handleSelectModel = useCallback(
    (modelId: string) => {
      useChatStore.getState().setModel(modelId)
      handleCloseModelMenu()
    },
    [handleCloseModelMenu]
  )

  const handleRemoveAttachment = useCallback((attachment: FileAttachment) => {
    useFileContextStore.getState().removeAttachment(attachment.id)

    const escapedName = attachment.fileName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const pattern =
      attachment.kind === 'snippet' && attachment.startLine != null && attachment.endLine != null
        ? `@${escapedName}:${attachment.startLine}-${attachment.endLine}\\s?`
        : `@${escapedName}(?!:\\d)\\s?`
    setInputValue((prev) => prev.replace(new RegExp(pattern, 'g'), ''))
  }, [])

  const handleAtMentionImmediate = useCallback(() => {
    const textarea = textareaRef.current
    if (!textarea) return

    // Insert @ at cursor position
    const start = textarea.selectionStart ?? inputValue.length
    const before = inputValue.slice(0, start)
    const after = inputValue.slice(start)
    const newValue = `${before}@${after}`
    setInputValue(newValue)

    // Focus and trigger mention detection
    requestAnimationFrame(() => {
      textarea.focus()
      const pos = start + 1
      textarea.setSelectionRange(pos, pos)
      mention.onInputChange(newValue)
    })
  }, [inputValue, mention])

  const handleAtMention = useCallback(() => {
    if (mentionClickTimeoutRef.current !== null) {
      window.clearTimeout(mentionClickTimeoutRef.current)
    }

    mentionClickTimeoutRef.current = window.setTimeout(() => {
      mentionClickTimeoutRef.current = null
      handleAtMentionImmediate()
    }, MENTION_DOUBLE_CLICK_DELAY_MS)
  }, [handleAtMentionImmediate])

  const handleAtMentionDoubleClick = useCallback(() => {
    if (mentionClickTimeoutRef.current !== null) {
      window.clearTimeout(mentionClickTimeoutRef.current)
      mentionClickTimeoutRef.current = null
    }

    setAutoIncludeActiveFile(!autoIncludeActiveFile)
  }, [autoIncludeActiveFile, setAutoIncludeActiveFile])

  return (
    <div ref={containerRef} className="px-4 pb-4">
      <div
        ref={textareaContainerRef}
        className={`rounded-xl border bg-[var(--color-input-bg)] p-2 transition-colors ${isDragOver ? 'border-dashed border-maek-red' : 'border-structure-line'}`}
        onPaste={handlePaste}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <AutoResizeTextarea
          ref={textareaRef}
          value={inputValue}
          onChange={handleInputChange}
          onSubmit={handleSend}
          onKeyDown={mention.onKeyDown}
          disabled={isStreaming}
          attachedFileNames={highlightFileNames}
        />
        <FileContextChips onRemove={handleRemoveAttachment} />
        <ImagePreviewChips />
        <UtilityToolbar
          isStreaming={isStreaming}
          selectedModelLabel={selectedModelLabel}
          selectedProviderId={selectedProviderId}
          isCompact={isCompact}
          autoIncludeActiveFile={autoIncludeActiveFile}
          hasInput={
            inputValue.trim().length > 0 || attachments.length > 0 || imageAttachments.length > 0
          }
          onSend={handleSend}
          onStop={handleStop}
          onOpenModelMenu={handleOpenModelMenu}
          onAtMention={handleAtMention}
          onAtMentionDoubleClick={handleAtMentionDoubleClick}
          onImageAttach={handleImageAttach}
        />
      </div>

      {mention.isOpen && mention.position && (
        <MentionPopover
          position={mention.position}
          files={mention.filteredFiles}
          focusedIndex={mention.focusedIndex}
          onSelect={mention.onSelect}
          onClose={mention.onClose}
        />
      )}

      {modelMenuAnchor && (
        <ModelMenu
          anchorEl={modelMenuAnchor}
          selectedModel={selectedModel}
          onSelect={handleSelectModel}
          onClose={handleCloseModelMenu}
        />
      )}
    </div>
  )
}
