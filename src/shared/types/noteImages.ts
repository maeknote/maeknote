// Images and videos added to a note from a dialog, the clipboard or a drop.

import type { NoteMediaKind } from '../noteMedia'

export interface OpenEditorImageDialogRequest {
  defaultPath?: string
  kind?: NoteMediaKind
}

export type OpenEditorImageDialogResult =
  | { success: true; filePaths: string[] }
  | { success: false; error: string; cancelled?: boolean }

export interface NoteImageImportFileSource {
  kind: 'file'
  filePath: string
}

export interface NoteImageImportClipboardSource {
  kind: 'clipboard'
  fileName: string
  mimeType: string
  dataBase64: string
}

export type NoteImageImportSource = NoteImageImportFileSource | NoteImageImportClipboardSource

export interface ImportNoteImagesRequest {
  notePath: string
  sources: NoteImageImportSource[]
}

export type ReadEditorClipboardSourcesResult =
  | { success: true; sources: NoteImageImportSource[] }
  | { success: false; error: string }

export interface ImportedNoteImage {
  fileName: string
  assetPath: string
  relativePath: string
  mimeType: string
  alt: string
}

export type ImportNoteImagesResult =
  | { success: true; imported: ImportedNoteImage[]; errors: string[] }
  | { success: false; error: string }
