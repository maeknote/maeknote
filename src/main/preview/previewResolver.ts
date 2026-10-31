import { basename, extname } from 'path'
import { CSV_EDIT_LIMITS } from '../../shared/csv'
import { CODE_LANGUAGE_BY_BASENAME, CODE_LANGUAGE_BY_EXTENSION } from '../../shared/codeLanguages'
import { readFile, stat, open } from 'fs/promises'
import type {
  CustomPageMountInfo,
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
  '.png': 'image',
  '.jpg': 'image',
  '.jpeg': 'image',
  '.gif': 'image',
  '.svg': 'image',
  '.webp': 'image'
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

  const bytes = await readFile(filePath)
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
    size: bytes.length,
    mime: getMimeTypeFromPath(filePath),
    bytes: bufferToArrayBuffer(bytes),
    ...(htmlPage ? { htmlPage } : {})
  }
}
