import type { Range } from '@tiptap/core'
import type { Editor } from '@tiptap/react'
import { dirname } from '@renderer/lib/pathUtils'
import type {
  ImportedNoteImage,
  NoteImageImportSource
} from '@shared/types'

interface ImportAndInsertNoteImagesOptions {
  editor: Editor
  notePath: string
  sources: NoteImageImportSource[]
  range?: Range
  insertPos?: number | null
}

interface FileWithPath extends File {
  path?: string
}

function getDefaultClipboardFileName(mimeType: string): string {
  switch (mimeType) {
    case 'image/jpeg':
      return 'pasted-image.jpg'
    case 'image/gif':
      return 'pasted-image.gif'
    case 'image/webp':
      return 'pasted-image.webp'
    default:
      return 'pasted-image.png'
  }
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = reader.result
      if (typeof result !== 'string') {
        reject(new Error('Failed to read image data'))
        return
      }

      const commaIndex = result.indexOf(',')
      resolve(commaIndex === -1 ? result : result.slice(commaIndex + 1))
    }
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read image data'))
    reader.readAsDataURL(file)
  })
}

function isAllowedImageMime(mimeType: string): boolean {
  return ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(mimeType)
}

function isAllowedImageExtension(fileName: string): boolean {
  return ['.png', '.jpg', '.jpeg', '.gif', '.webp'].some((extension) =>
    fileName.toLowerCase().endsWith(extension)
  )
}

export function isSupportedImageFile(file: File): boolean {
  const fileWithPath = file as FileWithPath
  return isAllowedImageMime(file.type) || isAllowedImageExtension(fileWithPath.path ?? file.name)
}

export async function filesToImportSources(files: File[]): Promise<NoteImageImportSource[]> {
  const sources = await Promise.all(
    files.map(async (file): Promise<NoteImageImportSource | null> => {
      if (!isSupportedImageFile(file)) return null

      const fileWithPath = file as FileWithPath
      if (fileWithPath.path) {
        return {
          kind: 'file',
          filePath: fileWithPath.path
        }
      }

      const mimeType = isAllowedImageMime(file.type) ? file.type : 'image/png'
      return {
        kind: 'clipboard',
        fileName: file.name || getDefaultClipboardFileName(mimeType),
        mimeType,
        dataBase64: await readFileAsBase64(file)
      }
    })
  )

  return sources.filter((source): source is NoteImageImportSource => source !== null)
}

export async function pickImageImportSources(notePath: string): Promise<NoteImageImportSource[] | null> {
  const result = await window.api.editorOpenImageDialog({ defaultPath: dirname(notePath) })
  if (!result.success) {
    if (result.cancelled) return null
    throw new Error(result.error)
  }

  return result.filePaths.map((filePath) => ({
    kind: 'file',
    filePath
  }))
}

function buildImageNodes(imported: ImportedNoteImage[]) {
  return [
    ...imported.map((image) => ({
      type: 'image',
      attrs: {
        src: image.relativePath,
        alt: image.alt,
        title: image.fileName
      }
    })),
    { type: 'paragraph' }
  ]
}

export async function importAndInsertNoteImages({
  editor,
  notePath,
  sources,
  range,
  insertPos
}: ImportAndInsertNoteImagesOptions): Promise<{ inserted: number; errors: string[] }> {
  const result = await window.api.editorImportNoteImages({ notePath, sources })
  if (!result.success) {
    throw new Error(result.error)
  }

  if (result.imported.length > 0) {
    const content = buildImageNodes(result.imported)
    let chain = editor.chain().focus()

    if (range) {
      chain = chain.deleteRange(range).insertContent(content)
    } else if (insertPos != null) {
      chain = chain.insertContentAt(insertPos, content)
    } else {
      chain = chain.insertContent(content)
    }

    chain.run()
  }

  return {
    inserted: result.imported.length,
    errors: result.errors
  }
}
