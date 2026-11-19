import { usePaneViewKey } from '../context/PaneViewContext'
import { useCallback, type Dispatch, type SetStateAction } from 'react'
import { useTabStore } from '../stores/tabStore'

export function useTabPreviewScale(
  tabId: string,
  defaultScale = 1
): [number, Dispatch<SetStateAction<number>>] {
  const viewKey = usePaneViewKey(tabId)
  const scale = useTabStore((state) => state.previewScalesByTabId[viewKey] ?? defaultScale)
  const updatePreviewScale = useTabStore((state) => state.updatePreviewScale)

  const setScale: Dispatch<SetStateAction<number>> = useCallback(
    (nextScale) => {
      const currentScale = useTabStore.getState().previewScalesByTabId[viewKey] ?? defaultScale
      const resolvedScale = typeof nextScale === 'function' ? nextScale(currentScale) : nextScale
      updatePreviewScale(viewKey, resolvedScale)
    },
    [defaultScale, viewKey, updatePreviewScale]
  )

  return [scale, setScale]
}
