import { existsSync } from 'node:fs'
import { nativeImage, type ClipboardItem } from 'electron'

const BOOKMARK_TYPE = 'electron application/bookmark'
/** MIME types and raw OS formats that can name files, such as `text/uri-list`. */
const FILE_TYPE = /file|url|uri/i

/** Reads one representation as text. Formats that cannot be read are skipped. */
async function readText(item: ClipboardItem, type: string): Promise<string> {
  try {
    if (type === BOOKMARK_TYPE) return (await item.getType(BOOKMARK_TYPE)).url
    const payload = await item.getType(type)
    return payload instanceof Blob ? await payload.text() : ''
  } catch {
    return ''
  }
}

/** Absolute paths in clipboard text: plain paths, `file://` URLs and macOS property lists. */
export function parseFilePathCandidates(value: string): string[] {
  const results: string[] = []

  for (const line of value
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)) {
    if (line.startsWith('file://')) {
      try {
        const url = new URL(line)
        if (url.protocol === 'file:') {
          results.push(decodeURIComponent(url.pathname))
        }
      } catch {
        // skip malformed URLs
      }
    } else if (line.startsWith('/')) {
      results.push(line)
    }
  }

  // Extract paths from plist XML (macOS NSFilenamesPboardType)
  if (value.includes('<?xml') && value.includes('<string>')) {
    for (const match of value.matchAll(/<string>([^<]{1,4096})<\/string>/g)) {
      const candidate = match[1].trim()
      if (candidate.startsWith('/')) {
        results.push(candidate)
      }
    }
  }

  return results
}

/** Existing files and folders the clipboard names, without duplicates. */
export async function clipboardFilePaths(items: readonly ClipboardItem[]): Promise<string[]> {
  const candidates = new Set<string>()
  for (const item of items) {
    for (const type of item.types) {
      if (type !== 'text/plain' && type !== BOOKMARK_TYPE && !FILE_TYPE.test(type)) continue
      for (const path of parseFilePathCandidates(await readText(item, type))) candidates.add(path)
    }
  }
  return [...candidates].filter((path) => existsSync(path))
}

/** The clipboard image as PNG bytes, or null when it holds no image. */
export async function clipboardPng(items: readonly ClipboardItem[]): Promise<Buffer | null> {
  for (const item of items) {
    const types = item.types.filter((type) => type.startsWith('image/'))
    const type = types.find((candidate) => candidate === 'image/png') ?? types[0]
    if (!type) continue
    const payload = await item.getType(type)
    if (!(payload instanceof Blob)) continue
    const image = nativeImage.createFromBuffer(Buffer.from(await payload.arrayBuffer()))
    if (!image.isEmpty()) return image.toPNG()
  }
  return null
}
