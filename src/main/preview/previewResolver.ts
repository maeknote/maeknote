import { basename, extname } from 'path'
import { NOTE_IMAGE_EXTENSIONS, NOTE_VIDEO_EXTENSIONS, noteMediaKind } from '../../shared/noteMedia'
import { CSV_EDIT_LIMITS } from '../../shared/csv'
import { CODE_LANGUAGE_BY_BASENAME, CODE_LANGUAGE_BY_EXTENSION } from '../../shared/codeLanguages'
import { stat, open } from 'fs/promises'
import type {
  CustomPageMountInfo,
  FileDiskStat,
  PreviewFormat,
  ReadPreviewSourceResult
} from '../../shared/types'

function asCodeFormats(languages: Readonly<Record<string, string>>): Record<string, PreviewFormat> {
  return Object.fromEntries(Object.keys(languages).map((key) => [key, 'code' as const]))
}

// Every highlighted language opens in the code viewer; the entries after the
// spread win, so HTML stays a page preview.
export const PREVIEW_EXTENSION_TO_FORMAT: Record<string, PreviewFormat> = {
  ...asCodeFormats(CODE_LANGUAGE_BY_EXTENSION),
  '.pdf': 'pdf',
  '.docx': 'docx',
  '.csv': 'csv',
  '.xlsx': 'xlsx',
  '.pptx': 'pptx',
  '.txt': 'text',
  '.log': 'text',
  '.html': 'html',
  '.htm': 'html',
  '.svg': 'image',
  ...Object.fromEntries(NOTE_IMAGE_EXTENSIONS.map((extension) => [extension, 'image'])),
  ...Object.fromEntries(NOTE_VIDEO_EXTENSIONS.map((extension) => [extension, 'video']))
}

export const PREVIEW_BASENAME_TO_FORMAT: Record<string, PreviewFormat> = {
  ...asCodeFormats(CODE_LANGUAGE_BY_BASENAME),
  '.gitignore': 'text'
}

export const PREVIEW_MAX_BYTES_BY_FORMAT: Record<PreviewFormat, number> = {
  pdf: 100 * 1024 * 1024,
  docx: 40 * 1024 * 1024,
  csv: 10 * 1024 * 1024,
  xlsx: 40 * 1024 * 1024,
  pptx: 40 * 1024 * 1024,
  image: 40 * 1024 * 1024,
  video: 0,
  html: 10 * 1024 * 1024,
  text: 5 * 1024 * 1024,
  code: 2 * 1024 * 1024
}

export function getPreviewFormatFromPath(filePath: string): PreviewFormat | null {
  const lowerBaseName = basename(filePath).toLowerCase()
  return (
    PREVIEW_BASENAME_TO_FORMAT[lowerBaseName] ??
    PREVIEW_EXTENSION_TO_FORMAT[extname(filePath).toLowerCase()] ??
    null
  )
}

function bufferToArrayBuffer(buffer: Buffer): ArrayBuffer {
  const output = new Uint8Array(buffer.byteLength)
  output.set(buffer)
  return output.buffer
}

function getRendererKind(
  format: PreviewFormat
): Extract<ReadPreviewSourceResult, { success: true }>['rendererKind'] {
  if (format === 'pdf') return 'pdf'
  if (format === 'docx') return 'docx-html'
  if (format === 'pptx') return 'pptx-flat'
  if (format === 'csv' || format === 'xlsx') return 'sheet'
  if (format === 'html') return 'html'
  if (format === 'text' || format === 'code') return 'text'
  return 'image'
}

/**
 * Reads a preview source. HTML previews also mount the page (`mountHtmlPage`)
 * so the iframe loads it from its own origin with the page API.
 */
export async function resolvePreviewSource(
  filePath: string,
  getMimeTypeFromPath: (filePath: string) => string | null,
  options?: {
    mountHtmlPage?: () => Promise<CustomPageMountInfo>
    preferredFormat?: PreviewFormat
  }
): Promise<ReadPreviewSourceResult> {
  const format = options?.preferredFormat ?? getPreviewFormatFromPath(filePath)
  if (!format) {
    return { success: false, error: 'Unsupported preview format' }
  }
  if (format === 'video' || noteMediaKind(extname(filePath)) === 'video') {
    return { success: false, error: 'Use the media stream to open this file.' }
  }
  if (format === 'xlsx') {
    return { success: false, error: 'Use the bounded spreadsheet preview to open this file.' }
  }

  const fileStat = await stat(filePath)
  if (format === 'csv' && fileStat.size > CSV_EDIT_LIMITS.bytes) {
    const handle = await open(filePath, 'r')
    try {
      const buffer = Buffer.alloc(256_000)
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
      return {
        success: true,
        filePath,
        originalFormat: format,
        rendererKind: 'sheet',
        sourceOrigin: 'original',
        derivedFromFormat: null,
        fallbackReason: 'CSV exceeds the editing byte limit. Partial read-only preview.',
        diskStat: { mtimeMs: Math.floor(fileStat.mtimeMs), size: fileStat.size },
        size: fileStat.size,
        mime: getMimeTypeFromPath(filePath),
        bytes: bufferToArrayBuffer(buffer.subarray(0, bytesRead))
      }
    } finally {
      await handle.close()
    }
  }
  const maxBytes = PREVIEW_MAX_BYTES_BY_FORMAT[format]
  if (fileStat.size > maxBytes) {
    return {
      success: false,
      error: `File is too large to preview (${Math.ceil(maxBytes / (1024 * 1024))}MB max)`
    }
  }

  const handle = await open(filePath, 'r')
  let diskStat: FileDiskStat
  let bytes: Buffer
  try {
    const before = await handle.stat()
    if (!before.isFile() || before.size > maxBytes)
      return { success: false, error: 'File exceeds the supported preview size.' }
    const buffer = Buffer.alloc(Math.min(before.size + 1, maxBytes + 1))
    let used = 0
    while (used < buffer.length) {
      const result = await handle.read(buffer, used, buffer.length - used, used)
      if (!result.bytesRead) break
      used += result.bytesRead
    }
    const after = await handle.stat()
    if (
      used !== before.size ||
      after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs ||
      after.ctimeMs !== before.ctimeMs
    )
      return { success: false, error: 'The file changed while being read. Reopen the preview.' }
    diskStat = { mtimeMs: Math.floor(after.mtimeMs), size: after.size }
    bytes = buffer.subarray(0, used)
  } finally {
    await handle.close()
  }
  const htmlPage =
    format === 'html' && options?.mountHtmlPage ? await options.mountHtmlPage() : undefined
  return {
    success: true,
    filePath,
    originalFormat: format,
    rendererKind: getRendererKind(format),
    sourceOrigin: 'original',
    derivedFromFormat: null,
    fallbackReason: null,
    diskStat,
    size: bytes.length,
    mime: getMimeTypeFromPath(filePath),
    bytes: bufferToArrayBuffer(bytes),
    ...(htmlPage ? { htmlPage } : {})
  }
}
