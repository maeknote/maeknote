import { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import { useIsStreaming, useSelectedModel, useChatStore } from '../stores/chatStore'
import { useAttachments, useFileContextStore } from '../stores/fileContextStore'
import { getModelById } from '@shared/ai-models'
import { useChat } from '../hooks/useChat'
import { useAutoResize } from '../hooks/useAutoResize'
import { useMentionAutocomplete } from '../hooks/useMentionAutocomplete'
import { AutoResizeTextarea } from './AutoResizeTextarea'
import { UtilityToolbar } from './UtilityToolbar'
import { FileContextChips } from './FileContextChips'
import { ModelMenu } from './overlays/ModelMenu'
import { MentionPopover } from './overlays/MentionPopover'

export function InputDeck() {
  const [inputValue, setInputValue] = useState('')
  const [modelMenuAnchor, setModelMenuAnchor] = useState<HTMLButtonElement | null>(null)

  const isStreaming = useIsStreaming()
  const selectedModel = useSelectedModel()
  const attachments = useAttachments()
  const { sendMessage, stopStreaming } = useChat()
  const { resetHeight } = useAutoResize()
  const textareaContainerRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const [isCompact, setIsCompact] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const modelDef = getModelById(selectedModel)
  const selectedModelLabel = modelDef?.label ?? selectedModel
  const selectedProviderId = modelDef?.providerId ?? ''

  const pendingInlineInsert = useFileContextStore((s) => s.pendingInlineInsert)
  const inputValueRef = useRef(inputValue)

  useEffect(() => {
    inputValueRef.current = inputValue
  }, [inputValue])

  const mention = useMentionAutocomplete({
    inputValue,
    setInputValue,
    textareaRef
  })

  // Build set of attached file names for mention highlighting
  const attachedFileNames = useMemo(
    () => new Set(attachments.map((a) => a.fileName)),
    [attachments]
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

  const handleSend = useCallback(() => {
    if (!inputValue.trim() && attachments.length === 0) return
    sendMessage(inputValue)
    setInputValue('')
    resetHeight()
  }, [inputValue, attachments.length, sendMessage, resetHeight])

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

  const handleAtMention = useCallback(() => {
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

  return (
    <div ref={containerRef} className="px-4 pb-4">
      <div
        ref={textareaContainerRef}
        className="rounded-xl border border-structure-line bg-[var(--color-input-bg)] p-2"
      >
        <AutoResizeTextarea
          ref={textareaRef}
          value={inputValue}
          onChange={handleInputChange}
          onSubmit={handleSend}
          onKeyDown={mention.onKeyDown}
          disabled={isStreaming}
          attachedFileNames={attachedFileNames}
        />
        <FileContextChips />
        <UtilityToolbar
          isStreaming={isStreaming}
          selectedModelLabel={selectedModelLabel}
          selectedProviderId={selectedProviderId}
          isCompact={isCompact}
          hasInput={inputValue.trim().length > 0 || attachments.length > 0}
          onSend={handleSend}
          onStop={handleStop}
          onOpenModelMenu={handleOpenModelMenu}
          onAtMention={handleAtMention}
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
