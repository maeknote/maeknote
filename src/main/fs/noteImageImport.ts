import { existsSync } from 'fs'
import { copyFile, mkdir, writeFile } from 'fs/promises'
import { basename, dirname, extname, join, parse, relative, sep } from 'path'
import type {
  ImportNoteImagesRequest,
  ImportedNoteImage,
  NoteImageImportClipboardSource,
  NoteImageImportFileSource
} from '../../shared/types'

const IMAGE_EXTENSION_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp'
}

const MIME_TO_EXTENSION: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp'
}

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
  const mimeExtension = MIME_TO_EXTENSION[source.mimeType]
  if (mimeExtension) return mimeExtension

  const fileExtension = extname(source.fileName).toLowerCase()
  if (IMAGE_EXTENSION_TO_MIME[fileExtension]) return fileExtension

  return null
}

function resolveFileMimeType(source: NoteImageImportFileSource): string | null {
  return IMAGE_EXTENSION_TO_MIME[extname(source.filePath).toLowerCase()] ?? null
}

function toRelativeAssetPath(notePath: string, assetPath: string): string {
  const relativePath = relative(dirname(notePath), assetPath).split(sep).join('/')
  return relativePath.startsWith('.') ? relativePath : `./${relativePath}`
}

async function generateUniqueAssetPath(
  assetsDir: string,
  notePath: string,
  index: number,
  extension: string
): Promise<string> {
  const noteStem = sanitizeFileSegment(parse(notePath).name)
  const timestamp = formatTimestamp(new Date())
  const sequence = String(index + 1).padStart(2, '0')

  let counter = 0
  while (true) {
    const suffix = counter === 0 ? '' : `-${String(counter + 1).padStart(2, '0')}`
    const nextFileName = `${noteStem}-${timestamp}-${sequence}${suffix}${extension}`
    const nextPath = join(assetsDir, nextFileName)
    if (!existsSync(nextPath)) {
      return nextPath
    }
    counter += 1
  }
}

async function importFileSource(
  notePath: string,
  assetsDir: string,
  source: NoteImageImportFileSource,
  index: number,
  authorize: (path: string, mode: 'source' | 'write') => void
): Promise<ImportedNoteImage> {
  const mimeType = resolveFileMimeType(source)
  if (!mimeType) {
    throw new Error(`Unsupported image type: ${basename(source.filePath)}`)
  }

  const extension = extname(source.filePath).toLowerCase()
  const assetPath = await generateUniqueAssetPath(assetsDir, notePath, index, extension)
  authorize(source.filePath, 'source')
  authorize(assetPath, 'write')
  await copyFile(source.filePath, assetPath)

  return {
    fileName: basename(assetPath),
    assetPath,
    relativePath: toRelativeAssetPath(notePath, assetPath),
    mimeType,
    alt: parse(basename(source.filePath)).name || 'Image'
  }
}

async function importClipboardSource(
  notePath: string,
  assetsDir: string,
  source: NoteImageImportClipboardSource,
  index: number,
  authorize: (path: string, mode: 'source' | 'write') => void
): Promise<ImportedNoteImage> {
  const extension = resolveClipboardExtension(source)
  if (!extension) {
    throw new Error(`Unsupported image type: ${source.fileName || source.mimeType}`)
  }

  const assetPath = await generateUniqueAssetPath(assetsDir, notePath, index, extension)
  const buffer = Buffer.from(source.dataBase64, 'base64')
  authorize(assetPath, 'write')
  await writeFile(assetPath, buffer)

  return {
    fileName: basename(assetPath),
    assetPath,
    relativePath: toRelativeAssetPath(notePath, assetPath),
    mimeType: IMAGE_EXTENSION_TO_MIME[extension] ?? source.mimeType,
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
      errors.push(error instanceof Error ? error.message : 'Failed to import image')
    }
  }

  return { imported, errors }
}
