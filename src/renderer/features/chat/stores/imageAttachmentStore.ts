import { create } from 'zustand'
import type { ImageAttachment } from '../types'

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp'
])
const MAX_FILE_SIZE = 5 * 1024 * 1024 // 5MB
const MAX_IMAGE_COUNT = 10

export interface ImageValidationError {
  fileName: string
  reason: string
}

interface ImageAttachmentState {
  images: ImageAttachment[]
  addImage: (dataUrl: string, mimeType: string, fileName: string) => ImageValidationError | null
  addImages: (
    items: { dataUrl: string; mimeType: string; fileName: string }[]
  ) => ImageValidationError[]
  removeImage: (id: string) => void
  clearImages: () => void
}

function estimateDataUrlSize(dataUrl: string): number {
  // data:image/png;base64, prefix ~ 22-30 chars
  const commaIndex = dataUrl.indexOf(',')
  if (commaIndex === -1) return 0
  const base64 = dataUrl.slice(commaIndex + 1)
  return Math.ceil((base64.length * 3) / 4)
}

export const useImageAttachmentStore = create<ImageAttachmentState>()((set, get) => ({
  images: [],

  addImage: (dataUrl, mimeType, fileName) => {
    const state = get()

    if (state.images.length >= MAX_IMAGE_COUNT) {
      return { fileName, reason: `Maximum ${MAX_IMAGE_COUNT} images allowed` }
    }

    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return { fileName, reason: 'Unsupported image format. Use PNG, JPG, GIF, or WebP' }
    }

    const fileSize = estimateDataUrlSize(dataUrl)
    if (fileSize > MAX_FILE_SIZE) {
      return { fileName, reason: 'Image exceeds 5MB limit' }
    }

    const image: ImageAttachment = {
      id: crypto.randomUUID(),
      dataUrl,
      mimeType,
      fileName,
      fileSize
    }
    set({ images: [...state.images, image] })
    return null
  },

  addImages: (items) => {
    const errors: ImageValidationError[] = []
    for (const item of items) {
      const error = get().addImage(item.dataUrl, item.mimeType, item.fileName)
      if (error) errors.push(error)
    }
    return errors
  },

  removeImage: (id) => {
    set((s) => ({ images: s.images.filter((img) => img.id !== id) }))
  },

  clearImages: () => set({ images: [] })
}))

// Selector hooks
export const useImageAttachments = (): ImageAttachment[] =>
  useImageAttachmentStore((s) => s.images)
