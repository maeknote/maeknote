// SPDX-License-Identifier: MIT

export const NOTE_IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.webp'] as const
export const NOTE_VIDEO_EXTENSIONS = ['.mp4', '.m4v', '.mov', '.webm', '.mkv'] as const

export const NOTE_MEDIA_MIME: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska'
}

export type NoteMediaKind = 'image' | 'video'

export function noteMediaKind(pathOrSrc: string): NoteMediaKind | null {
  const path = pathOrSrc.split(/[?#]/, 1)[0].toLowerCase()
  if (NOTE_VIDEO_EXTENSIONS.some((extension) => path.endsWith(extension))) return 'video'
  if (NOTE_IMAGE_EXTENSIONS.some((extension) => path.endsWith(extension))) return 'image'
  return null
}

export const VIDEO_FILE_REQUIRED = 'Add videos from a file: drop or paste the file itself.'
