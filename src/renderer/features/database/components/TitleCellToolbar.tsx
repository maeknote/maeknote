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
    <div className="absolute top-0.5 right-0.5 flex items-center gap-0.5 opacity-0 pointer-events-none focus-within:opacity-100 focus-within:pointer-events-auto group-focus-within/title:opacity-100 group-focus-within/card:opacity-100 group-hover/card:opacity-100 group-hover/title:opacity-100 group-focus-within/title:pointer-events-auto group-hover/card:pointer-events-auto group-hover/title:pointer-events-auto transition-opacity">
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
          <ExternalLink className="h-4 w-4" />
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
          <Maximize2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}
