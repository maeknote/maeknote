import { useState, useCallback, useRef } from 'react'
import { useIsStreaming, useSelectedModel, useChatStore, MODELS } from '../stores/chatStore'
import { useChat } from '../hooks/useChat'
import { useAutoResize } from '../hooks/useAutoResize'
import { AutoResizeTextarea } from './AutoResizeTextarea'
import { UtilityToolbar } from './UtilityToolbar'
import { ModelMenu } from './overlays/ModelMenu'

export function InputDeck() {
  const [inputValue, setInputValue] = useState('')
  const [modelMenuAnchor, setModelMenuAnchor] = useState<HTMLButtonElement | null>(null)

  const isStreaming = useIsStreaming()
  const selectedModel = useSelectedModel()
  const { sendMessage, stopStreaming } = useChat()
  const { resetHeight } = useAutoResize()
  const textareaContainerRef = useRef<HTMLDivElement>(null)

  const selectedModelLabel = MODELS.find((m) => m.id === selectedModel)?.label ?? selectedModel

  const handleSend = useCallback(() => {
    if (!inputValue.trim()) return
    sendMessage(inputValue)
    setInputValue('')
    resetHeight()
  }, [inputValue, sendMessage, resetHeight])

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
      useChatStore.getState().setModel(modelId as typeof selectedModel)
      handleCloseModelMenu()
    },
    [handleCloseModelMenu, selectedModel]
  )

  return (
    <div className="px-4 pb-4">
      <div
        ref={textareaContainerRef}
        className="rounded-xl border border-structure-line bg-[var(--color-input-bg)] p-2"
      >
        <AutoResizeTextarea
          value={inputValue}
          onChange={setInputValue}
          onSubmit={handleSend}
          disabled={isStreaming}
        />
        <UtilityToolbar
          isStreaming={isStreaming}
          selectedModelLabel={selectedModelLabel}
          hasInput={inputValue.trim().length > 0}
          onSend={handleSend}
          onStop={handleStop}
          onOpenModelMenu={handleOpenModelMenu}
        />
      </div>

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
