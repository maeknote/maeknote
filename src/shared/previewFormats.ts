// Which files open in a tab, and in which preview. Shared so the main process
// (tab view kind) and the renderer (link picker) agree on what is openable.

import { NOTE_IMAGE_EXTENSIONS, NOTE_VIDEO_EXTENSIONS } from './noteMedia'
import { CODE_LANGUAGE_BY_BASENAME, CODE_LANGUAGE_BY_EXTENSION } from './codeLanguages'
import type { PreviewFormat } from './types'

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

/** Last path segment, either separator. */
function baseNameOf(filePath: string): string {
  const segments = filePath.replaceAll('\\', '/').split('/')
  return segments[segments.length - 1] ?? ''
}

/** Extension with its dot, like node's `extname`: empty for `.bashrc` and `README`. */
function extensionOf(baseName: string): string {
  const dotIndex = baseName.lastIndexOf('.')
  return dotIndex <= 0 ? '' : baseName.slice(dotIndex)
}

export function getPreviewFormatFromPath(filePath: string): PreviewFormat | null {
  const lowerBaseName = baseNameOf(filePath).toLowerCase()
  return (
    PREVIEW_BASENAME_TO_FORMAT[lowerBaseName] ??
    PREVIEW_EXTENSION_TO_FORMAT[extensionOf(lowerBaseName)] ??
    null
  )
}

/**
 * Whether a file opens as a note or a preview tab (not the "unsupported" tab).
 * Mirrors the main process's tab view kind: `.md` → editor, preview format → preview.
 */
export function isOpenableFileName(filePath: string): boolean {
  const lowerBaseName = baseNameOf(filePath).toLowerCase()
  return extensionOf(lowerBaseName) === '.md' || getPreviewFormatFromPath(lowerBaseName) !== null
}
