import { useAutoResize } from '../hooks/useAutoResize'

interface AutoResizeTextareaProps {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  placeholder?: string
  disabled?: boolean
}

export function AutoResizeTextarea({
  value,
  onChange,
  onSubmit,
  placeholder = 'Ask anything...',
  disabled = false,
}: AutoResizeTextareaProps) {
  const { textareaRef, adjustHeight } = useAutoResize()

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    onChange(e.target.value)
    adjustHeight()
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      onSubmit()
    }
  }

  return (
    <textarea
      ref={textareaRef}
      value={value}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      placeholder={placeholder}
      disabled={disabled}
      className="w-full resize-none bg-transparent text-sm text-neutral-ink placeholder:text-muted-text focus:outline-none px-2 py-1.5"
      style={{ minHeight: '40px', maxHeight: '200px', overflowY: 'hidden' }}
      rows={1}
    />
  )
}
