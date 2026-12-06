import { useEffect, useRef, useState, type ReactElement } from 'react'
import { usePaneViewKey } from '../../context/PaneViewContext'
import { UNPLAYABLE_VIDEO, useMediaStream } from '../../hooks/useMediaStream'
import { UnsupportedFileView } from '../UnsupportedFileView'
import { VideoPlayer } from '../VideoPlayer'
import { DocumentViewer } from './DocumentViewer'
import { PreviewLoadingView } from './PreviewLoadingView'
import type { PreviewPaneProps } from './types'

const positions = new Map<string, number>()
const MAX_POSITIONS = 128

function rememberPosition(key: string, time: number): void {
  positions.delete(key)
  positions.set(key, time)
  const oldest = positions.keys().next().value
  if (positions.size > MAX_POSITIONS && oldest !== undefined) positions.delete(oldest)
}

export function VideoPreviewPane({
  tab,
  isActive = true,
  onResources
}: PreviewPaneProps): ReactElement {
  const pane = usePaneViewKey(tab.id)
  const positionKey = `${tab.sessionId}:${pane}`
  const stream = useMediaStream(tab.id, tab.previewNonce)
  const [estimate, setEstimate] = useState({ url: '', bytes: 0 })
  const { url } = stream
  const renderBytes = url && estimate.url === url ? estimate.bytes : 0
  const resources = useRef(onResources)
  resources.current = onResources

  useEffect(() => {
    resources.current?.({ source: null, renderBytes })
  }, [renderBytes])

  if (stream.loading) return <PreviewLoadingView label="Preparing video preview..." />
  if (!url) {
    return <UnsupportedFileView message={stream.error || UNPLAYABLE_VIDEO} filePath={tab.id} />
  }

  return (
    <DocumentViewer
      tabId={tab.id}
      layout="flush"
      backgroundClassName="bg-black"
      scrollClassName="p-0 overflow-hidden"
      contentClassName="h-full"
    >
      <VideoPlayer
        key={url}
        src={url}
        aria-label={tab.name}
        className="block h-full w-full min-h-0 object-contain"
        active={isActive}
        onLoadedMetadata={({ currentTarget: video }) => {
          const time = positions.get(positionKey)
          if (time && time < video.duration) video.currentTime = time
          setEstimate({ url, bytes: video.videoWidth * video.videoHeight * 4 * 4 })
          stream.onPlayable(video)
        }}
        onTimeUpdate={({ currentTarget: video }) =>
          rememberPosition(positionKey, video.currentTime)
        }
        onPause={({ currentTarget: video }) => rememberPosition(positionKey, video.currentTime)}
        onError={({ currentTarget: video }) => stream.onPlayerError(video)}
      />
    </DocumentViewer>
  )
}
