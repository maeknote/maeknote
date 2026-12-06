import { noteMediaKind, type NoteMediaKind } from '@shared/noteMedia'
import type { Range } from '@tiptap/core'
import type { Editor } from '@tiptap/react'
import { dirname } from '@renderer/lib/pathUtils'
import type { ImportedNoteImage, NoteImageImportSource } from '@shared/types'
import {
  addNoteImagePlaceholder,
  findNoteImagePlaceholderPos,
  removeNoteImagePlaceholder
} from '../extensions/image'

interface ImportAndInsertNoteImagesOptions {
  editor: Editor
  notePath: string
  sources: NoteImageImportSource[]
  range?: Range
  insertPos?: number | null
  anchorId?: string
}

function createAnchorId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `note-image-${Date.now()}-${Math.random()}`
}

function isFileUrl(value: string): boolean {
  return /^file:\/\//i.test(value)
}

function toFilePathFromUrl(value: string): string | null {
  try {
    const url = new URL(value)
    if (url.protocol !== 'file:') return null
    return decodeURIComponent(url.pathname)
  } catch {
    return null
  }
}

function normalizePotentialFilePath(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  if (isFileUrl(trimmed)) {
    return toFilePathFromUrl(trimmed)
  }
  if (trimmed.startsWith('/')) {
    return trimmed
  }
  return null
}

function parseUriList(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
}

function buildImageNodes(imported: ImportedNoteImage[]) {
  return imported.map((image) => ({
    src: image.relativePath,
    alt: image.alt,
    title: image.fileName
  }))
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result
      if (typeof result === 'string') {
        resolve(result)
        return
      }

      reject(new Error(`Failed to read ${file.name}`))
    }
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`))
    reader.readAsDataURL(file)
  })
}

function extractBase64FromDataUrl(dataUrl: string): string {
  const delimiterIndex = dataUrl.indexOf(',')
  if (delimiterIndex === -1) {
    throw new Error('Invalid image payload')
  }

  return dataUrl.slice(delimiterIndex + 1)
}

function mediaFileKind(file: File): NoteMediaKind | null {
  if (file.type.startsWith('video/')) return 'video'
  return mediaPathKind(file.name) ?? (file.type.startsWith('image/') ? 'image' : null)
}

function mediaPathKind(filePath: string): NoteMediaKind | null {
  const extension = /\.[^./]+$/.exec(filePath)?.[0]
  return extension ? noteMediaKind(extension) : null
}

export function extractFileImportSources(files: File[]) {
  const sources: NoteImageImportSource[] = []
  const imageFiles: File[] = []
  let hasRawVideo = false
  for (const file of files) {
    const kind = mediaFileKind(file)
    if (!kind) continue

    let path = ''
    try {
      path = window.api.getFilePathForDrop(file)
    } catch {
      // Files from the web clipboard may not have a native path.
    }
    if (path && mediaPathKind(path)) {
      sources.push({ kind: 'file', filePath: path })
    } else if (kind === 'video') {
      hasRawVideo = true
    } else {
      imageFiles.push(file)
    }
  }
  return { sources, imageFiles, hasRawVideo }
}

export async function readImageFilesAsImportSources(
  files: File[]
): Promise<{ sources: NoteImageImportSource[]; errors: string[] }> {
  const sources: NoteImageImportSource[] = []
  const errors: string[] = []

  for (const file of files) {
    if (mediaFileKind(file) !== 'image') continue

    try {
      const dataUrl = await readFileAsDataUrl(file)
      sources.push({
        kind: 'clipboard',
        fileName: file.name || 'pasted-image.png',
        mimeType: file.type || 'image/png',
        dataBase64: extractBase64FromDataUrl(dataUrl)
      })
    } catch (error) {
      errors.push(error instanceof Error ? error.message : `Failed to read ${file.name || 'image'}`)
    }
  }

  return { sources, errors }
}

function insertImportedImagesAtAnchor(
  editor: Editor,
  anchorId: string,
  imported: ImportedNoteImage[]
): void {
  if (findNoteImagePlaceholderPos(editor, anchorId) == null) {
    throw new Error('Media insertion target was lost')
  }

  const insertedSuccessfully = editor.commands.insertImportedImages({
    anchorId,
    images: buildImageNodes(imported)
  })

  if (!insertedSuccessfully) {
    throw new Error('Failed to insert media into the editor')
  }
}

export function createNoteImageInsertionAnchor(
  editor: Editor,
  {
    range,
    insertPos,
    mediaKind
  }: { range?: Range; insertPos?: number | null; mediaKind: NoteMediaKind }
): string {
  const anchorId = createAnchorId()
  addNoteImagePlaceholder(editor, { id: anchorId, range, insertPos, mediaKind })
  return anchorId
}

export function clearNoteImageInsertionAnchor(editor: Editor, anchorId: string): void {
  removeNoteImagePlaceholder(editor, anchorId)
}

export function getImportSourcesFromUriPayload(value: string): NoteImageImportSource[] {
  const seen = new Set<string>()
  const candidates = parseUriList(value)
    .map(normalizePotentialFilePath)
    .filter((filePath): filePath is string => !!filePath && mediaPathKind(filePath) !== null)

  return candidates.flatMap((filePath) => {
    if (seen.has(filePath)) return []
    seen.add(filePath)
    return [{ kind: 'file' as const, filePath }]
  })
}

export async function pickMediaImportSources(
  notePath: string,
  kind: NoteMediaKind
): Promise<NoteImageImportSource[] | null> {
  const result = await window.api.editorOpenImageDialog({ defaultPath: dirname(notePath), kind })
  if (!result.success) {
    if (result.cancelled) return null
    throw new Error(result.error)
  }

  return result.filePaths.map((filePath) => ({
    kind: 'file' as const,
    filePath
  }))
}

export async function importAndInsertNoteImages({
  editor,
  notePath,
  sources,
  range,
  insertPos,
  anchorId
}: ImportAndInsertNoteImagesOptions): Promise<{ inserted: number; errors: string[] }> {
  if (editor.isDestroyed) return { inserted: 0, errors: [] }
  const mediaKind = sources.some(
    (source) => source.kind === 'file' && mediaPathKind(source.filePath) === 'video'
  )
    ? 'video'
    : 'image'
  const activeAnchorId =
    anchorId ?? createNoteImageInsertionAnchor(editor, { range, insertPos, mediaKind })

  try {
    const result = await window.api.editorImportNoteImages({ notePath, sources })
    if (!result.success) {
      throw new Error(result.error)
    }

    if (editor.isDestroyed) return { inserted: 0, errors: result.errors }

    if (result.imported.length > 0) {
      insertImportedImagesAtAnchor(editor, activeAnchorId, result.imported)
    } else if (result.errors.length === 0) {
      throw new Error('No media files were imported')
    }

    return {
      inserted: result.imported.length,
      errors: result.errors
    }
  } finally {
    if (!editor.isDestroyed) clearNoteImageInsertionAnchor(editor, activeAnchorId)
  }
}
