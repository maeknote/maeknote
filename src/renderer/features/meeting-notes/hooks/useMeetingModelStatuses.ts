import { useCallback, useEffect, useState } from 'react'
import { useToast } from '@renderer/shared/components'
import type { MeetingModelStatus, MeetingTranscriptionModel } from '@shared/meeting-notes'

interface MeetingModelStatusActions {
  statuses: MeetingModelStatus[]
  refreshStatuses: () => Promise<void>
  downloadModel: (model: MeetingTranscriptionModel) => Promise<void>
  cancelModelDownload: (model: MeetingTranscriptionModel) => Promise<void>
  removeModel: (model: MeetingTranscriptionModel) => Promise<void>
  openModelDirectory: () => Promise<void>
}

export function useMeetingModelStatuses(): MeetingModelStatusActions {
  const { showToast } = useToast()
  const [statuses, setStatuses] = useState<MeetingModelStatus[]>([])

  const applyStatus = useCallback((nextStatus: MeetingModelStatus): void => {
    setStatuses((current) => {
      const exists = current.some((status) => status.id === nextStatus.id)
      if (!exists) return [...current, nextStatus]
      return current.map((status) => (status.id === nextStatus.id ? nextStatus : status))
    })
  }, [])

  const refreshStatuses = useCallback(async (): Promise<void> => {
    const result = await window.api.meetingNotes.getModelStatuses()
    if (!result.success) {
      showToast(result.error, 'error')
      return
    }
    setStatuses(result.statuses)
  }, [showToast])

  useEffect(() => {
    void refreshStatuses()
    const unsubscribe = window.api.meetingNotes.onModelStatusChanged(applyStatus)
    return () => unsubscribe()
  }, [applyStatus, refreshStatuses])

  const downloadModel = useCallback(
    async (model: MeetingTranscriptionModel): Promise<void> => {
      const result = await window.api.meetingNotes.downloadModel({ model })
      if (!result.success) {
        showToast(result.error, 'error')
        return
      }
      applyStatus(result.status)
    },
    [applyStatus, showToast]
  )

  const cancelModelDownload = useCallback(
    async (model: MeetingTranscriptionModel): Promise<void> => {
      const result = await window.api.meetingNotes.cancelModelDownload({ model })
      if (!result.success) {
        showToast(result.error, 'error')
        return
      }
      applyStatus(result.status)
    },
    [applyStatus, showToast]
  )

  const removeModel = useCallback(
    async (model: MeetingTranscriptionModel): Promise<void> => {
      const result = await window.api.meetingNotes.removeModel({ model })
      if (!result.success) {
        showToast(result.error, 'error')
        return
      }
      applyStatus(result.status)
    },
    [applyStatus, showToast]
  )

  const openModelDirectory = useCallback(async (): Promise<void> => {
    const result = await window.api.meetingNotes.openModelDirectory()
    if (!result.success) showToast(result.error, 'error')
  }, [showToast])

  return {
    statuses,
    refreshStatuses,
    downloadModel,
    cancelModelDownload,
    removeModel,
    openModelDirectory
  }
}
