// Previews of files that are not notes, and media streams.

import type { CustomPageMountInfo } from './customPages'
import type { FileDiskStat } from './watcher'

export type PreviewFormat =
  | 'pdf'
  | 'docx'
  | 'csv'
  | 'xlsx'
  | 'pptx'
  | 'image'
  | 'video'
  | 'text'
  | 'code'
  | 'html'

export type PreviewRendererKind =
  | 'pdf'
  | 'docx-html'
  | 'pptx-flat'
  | 'sheet'
  | 'image'
  | 'text'
  | 'html'

export type PreviewSourceOrigin = 'original' | 'derived'

export interface GetFileViewKindRequest {
  filePath: string
}

export type GetFileViewKindResult =
  | { success: true; viewKind: 'editor'; previewFormat: null }
  | { success: true; viewKind: 'preview'; previewFormat: PreviewFormat }
  | { success: true; viewKind: 'unsupported'; previewFormat: null }
  | { success: false; error: string }

export interface MediaStreamInfo {
  token: string
  url: string
  mime: string
  size: number
}

export type OpenMediaStreamResult =
  | ({ success: true } & MediaStreamInfo)
  | { success: false; error: string }

export interface ReadPreviewSourceRequest {
  filePath: string
  preferredFormat?: PreviewFormat
}

export type ReadPreviewSourceResult =
  | {
      success: true
      filePath: string
      originalFormat: PreviewFormat
      rendererKind: PreviewRendererKind
      diskStat: FileDiskStat
      sourceOrigin: PreviewSourceOrigin
      derivedFromFormat: Exclude<PreviewFormat, 'pdf' | 'csv' | 'xlsx' | 'image'> | null
      fallbackReason: string | null
      size: number
      mime: string | null
      bytes: ArrayBuffer
      /** Present for HTML previews: the mounted page the iframe loads. */
      htmlPage?: CustomPageMountInfo
    }
  | { success: false; error: string }
