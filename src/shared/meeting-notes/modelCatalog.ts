import type { MeetingModelCatalogItem, MeetingTranscriptionModel } from './types'

export const MEETING_NOTES_MODEL_RELEASE_TAG = 'meeting-notes-models-v1'
export const MEETING_NOTES_MODEL_MANIFEST_ASSET = 'meeting-notes-models.json'
export const MEETING_NOTES_MODEL_MANIFEST_URL =
  'https://github.com/maeknote/maeknote-release/releases/download/meeting-notes-models-v1/meeting-notes-models.json'

export const MEETING_NOTES_MODEL_CATALOG: MeetingModelCatalogItem[] = [
  {
    id: 'small',
    label: 'Small',
    fileName: 'ggml-small.bin',
    approximateSizeBytes: 488_000_000,
    releaseTag: MEETING_NOTES_MODEL_RELEASE_TAG,
    assetName: 'ggml-small.bin'
  },
  {
    id: 'large-v3-turbo',
    label: 'Large v3 Turbo',
    fileName: 'ggml-large-v3-turbo.bin',
    approximateSizeBytes: 1_620_000_000,
    releaseTag: MEETING_NOTES_MODEL_RELEASE_TAG,
    assetName: 'ggml-large-v3-turbo.bin'
  }
]

export function isMeetingTranscriptionModel(value: string): value is MeetingTranscriptionModel {
  return MEETING_NOTES_MODEL_CATALOG.some((model) => model.id === value)
}

export function getMeetingModelCatalogItem(
  model: MeetingTranscriptionModel
): MeetingModelCatalogItem {
  return MEETING_NOTES_MODEL_CATALOG.find((item) => item.id === model)!
}
