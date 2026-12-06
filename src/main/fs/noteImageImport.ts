import { constants } from 'node:fs'
import { copyFile, mkdir, writeFile } from 'fs/promises'
import { basename, dirname, extname, join, parse, relative, sep } from 'path'
import type {
  ImportNoteImagesRequest,
  ImportedNoteImage,
  NoteImageImportClipboardSource,
  NoteImageImportFileSource
} from '../../shared/types'

import {
  NOTE_IMAGE_EXTENSIONS,
  NOTE_MEDIA_MIME,
  VIDEO_FILE_REQUIRED,
  noteMediaKind
} from '../../shared/noteMedia'

const MIME_TO_IMAGE_EXTENSION = new Map<string, string>(
  [...NOTE_IMAGE_EXTENSIONS].reverse().map((extension) => [NOTE_MEDIA_MIME[extension], extension])
)

function sanitizeFileSegment(value: string): string {
  const trimmed = value.trim().toLowerCase()
  const normalized = trimmed
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  return normalized || 'note'
}

function formatTimestamp(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const seconds = String(date.getSeconds()).padStart(2, '0')
  return `${year}${month}${day}-${hours}${minutes}${seconds}`
}

function resolveClipboardExtension(source: NoteImageImportClipboardSource): string | null {
  const mimeExtension = MIME_TO_IMAGE_EXTENSION.get(source.mimeType)
  if (mimeExtension) return mimeExtension

  const fileExtension = extname(source.fileName).toLowerCase()
  if (noteMediaKind(fileExtension) === 'image') return fileExtension

  return null
}

function toRelativeAssetPath(notePath: string, assetPath: string): string {
  const relativePath = relative(dirname(notePath), assetPath).split(sep).join('/')
  return relativePath.startsWith('../') ? relativePath : `./${relativePath}`
}

async function writeUniqueAsset(
  assetsDir: string,
  notePath: string,
  index: number,
  extension: string,
  save: (path: string) => Promise<void>
): Promise<string> {
  const noteStem = sanitizeFileSegment(parse(notePath).name)
  const timestamp = formatTimestamp(new Date())
  const sequence = String(index + 1).padStart(2, '0')

  let counter = 0
  while (true) {
    const suffix = counter === 0 ? '' : `-${String(counter + 1).padStart(2, '0')}`
    const nextFileName = `${noteStem}-${timestamp}-${sequence}${suffix}${extension}`
    const nextPath = join(assetsDir, nextFileName)
    try {
      await save(nextPath)
      return nextPath
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error
      counter += 1
    }
  }
}

async function importFileSource(
  notePath: string,
  assetsDir: string,
  source: NoteImageImportFileSource,
  index: number,
  authorize: (path: string, mode: 'source' | 'write') => void
): Promise<ImportedNoteImage> {
  const extension = extname(source.filePath).toLowerCase()
  const mimeType = NOTE_MEDIA_MIME[extension]
  if (!mimeType) {
    throw new Error(`Unsupported media type: ${basename(source.filePath)}`)
  }

  const assetPath = await writeUniqueAsset(assetsDir, notePath, index, extension, (path) => {
    authorize(source.filePath, 'source')
    authorize(path, 'write')
    return copyFile(source.filePath, path, constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL)
  })

  return {
    fileName: basename(assetPath),
    assetPath,
    relativePath: toRelativeAssetPath(notePath, assetPath),
    mimeType,
    alt:
      parse(basename(source.filePath)).name || (mimeType.startsWith('video/') ? 'Video' : 'Image')
  }
}

async function importClipboardSource(
  notePath: string,
  assetsDir: string,
  source: NoteImageImportClipboardSource,
  index: number,
  authorize: (path: string, mode: 'source' | 'write') => void
): Promise<ImportedNoteImage> {
  if (source.mimeType.startsWith('video/') || noteMediaKind(extname(source.fileName)) === 'video') {
    throw new Error(VIDEO_FILE_REQUIRED)
  }

  const extension = resolveClipboardExtension(source)
  if (!extension) {
    throw new Error(`Unsupported image type: ${source.fileName || source.mimeType}`)
  }

  const buffer = Buffer.from(source.dataBase64, 'base64')
  const assetPath = await writeUniqueAsset(assetsDir, notePath, index, extension, (path) => {
    authorize(path, 'write')
    return writeFile(path, buffer, { flag: 'wx' })
  })

  return {
    fileName: basename(assetPath),
    assetPath,
    relativePath: toRelativeAssetPath(notePath, assetPath),
    mimeType: NOTE_MEDIA_MIME[extension] ?? source.mimeType,
    alt: parse(source.fileName || basename(assetPath)).name || 'Image'
  }
}

export async function importNoteImages(
  req: ImportNoteImagesRequest,
  authorize: (path: string, mode: 'source' | 'write') => void = () => {}
): Promise<{ imported: ImportedNoteImage[]; errors: string[] }> {
  const { notePath, sources } = req
  const imported: ImportedNoteImage[] = []
  const errors: string[] = []

  if (sources.length === 0) {
    return { imported, errors }
  }

  const assetsDir = join(dirname(notePath), '.maek-assets')
  authorize(assetsDir, 'write')
  await mkdir(assetsDir, { recursive: true })

  for (const [index, source] of sources.entries()) {
    try {
      if (source.kind === 'file') {
        imported.push(await importFileSource(notePath, assetsDir, source, index, authorize))
      } else {
        imported.push(await importClipboardSource(notePath, assetsDir, source, index, authorize))
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : 'Failed to import media')
    }
  }

  return { imported, errors }
}
