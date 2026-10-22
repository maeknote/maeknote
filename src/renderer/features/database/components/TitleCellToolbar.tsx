import type { ReactElement } from 'react'
import { ExternalLink, Maximize2 } from 'lucide-react'

interface TitleCellToolbarProps {
  onOpenAsPage: () => void
  onOpenInPopup: () => void
}

export function TitleCellToolbar({
  onOpenAsPage,
  onOpenInPopup
}: TitleCellToolbarProps): ReactElement {
  return (
    <div className="absolute top-0.5 right-0.5 flex items-center gap-0.5 opacity-0 pointer-events-none group-hover/title:opacity-100 group-hover/title:pointer-events-auto transition-opacity">
      <div className="group/btn relative">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onOpenAsPage()
          }}
          className="title-cell-action-btn"
          aria-label="Open in new tab"
        >
          <ExternalLink className="h-3 w-3" />
        </button>
      </div>
      <div className="group/btn relative">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onOpenInPopup()
          }}
          className="title-cell-action-btn"
          aria-label="Open in center peek"
        >
          <Maximize2 className="h-3 w-3" />
        </button>
      </div>
    </div>
  )
}
