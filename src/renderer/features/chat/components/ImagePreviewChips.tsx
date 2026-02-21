import { X } from 'lucide-react'
import { useImageAttachments, useImageAttachmentStore } from '../stores/imageAttachmentStore'

export function ImagePreviewChips() {
  const images = useImageAttachments()

  if (images.length === 0) return null

  return (
    <div className="flex flex-wrap gap-1.5 px-2 pt-1.5">
      {images.map((img) => (
        <div key={img.id} className="group relative w-14 h-14 rounded-lg overflow-hidden">
          <img
            src={img.dataUrl}
            alt={img.fileName}
            className="w-full h-full object-cover"
          />
          <button
            className="absolute top-0.5 right-0.5 flex items-center justify-center w-4 h-4 rounded-full bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity"
            onClick={() => useImageAttachmentStore.getState().removeImage(img.id)}
            aria-label={`Remove ${img.fileName}`}
          >
            <X className="w-2.5 h-2.5" />
          </button>
        </div>
      ))}
    </div>
  )
}
