import { ImagePlus, AtSign, ChevronDown, ArrowUp, Square } from 'lucide-react'
import { Button } from '@renderer/shared/components'
import { cn } from '@renderer/lib/utils'
import { ProviderIcon } from './ProviderIcon'

interface UtilityToolbarProps {
  isStreaming: boolean
  selectedModelLabel: string
  selectedProviderId: string
  isCompact: boolean
  autoIncludeActiveFile: boolean
  hasInput: boolean
  onSend: () => void
  onStop: () => void
  onOpenModelMenu: (anchorEl: HTMLButtonElement) => void
  onAtMention?: () => void
  onAtMentionDoubleClick?: () => void
  onImageAttach?: () => void
}

export function UtilityToolbar({
  isStreaming,
  selectedModelLabel,
  selectedProviderId,
  isCompact,
  autoIncludeActiveFile,
  hasInput,
  onSend,
  onStop,
  onOpenModelMenu,
  onAtMention,
  onAtMentionDoubleClick,
  onImageAttach
}: UtilityToolbarProps) {
  return (
    <div className="flex items-center justify-between px-1 pt-1">
      {/* Left: tools + model */}
      <div className="flex items-center gap-0.5 min-w-0">
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          aria-label="Attach image"
          onClick={onImageAttach}
        >
          <ImagePlus className="w-4 h-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className={cn(
            'h-7 w-7',
            autoIncludeActiveFile &&
              'bg-maek-red/10 text-maek-red hover:bg-maek-red/15 hover:text-maek-red'
          )}
          aria-label="Mention"
          aria-pressed={autoIncludeActiveFile}
          onClick={onAtMention}
          onDoubleClick={onAtMentionDoubleClick}
        >
          <AtSign className="w-4 h-4" />
        </Button>

        <button
          className="flex min-w-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-text transition-colors hover:bg-black/[0.04]"
          onClick={(e) => onOpenModelMenu(e.currentTarget)}
        >
          {selectedProviderId && <ProviderIcon providerId={selectedProviderId} size={16} />}
          {!isCompact && <span className="truncate max-w-[120px]">{selectedModelLabel}</span>}
          <ChevronDown className="w-3 h-3 shrink-0" />
        </button>
      </div>

      {/* Right: send / stop */}
      <div>
        {isStreaming ? (
          <button
            onClick={onStop}
            className="flex items-center justify-center w-7 h-7 rounded-full bg-neutral-ink/10 text-neutral-ink hover:bg-maek-red hover:text-white transition-colors"
            aria-label="Stop"
          >
            <Square className="w-3 h-3" />
          </button>
        ) : (
          <button
            onClick={onSend}
            disabled={!hasInput}
            className={cn(
              'flex items-center justify-center w-7 h-7 rounded-full transition-colors',
              hasInput
                ? 'bg-maek-red text-white hover:bg-maek-red/90'
                : 'bg-neutral-ink/10 text-muted-text cursor-not-allowed'
            )}
            aria-label="Send"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  )
}
