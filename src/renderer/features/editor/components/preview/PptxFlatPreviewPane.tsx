import { useEffect, useMemo, useState } from 'react'
import JSZip from 'jszip'
import type {
  PptxDeckData,
  PptxSlideBlock,
  PptxSlideData,
  PreviewFormatProps,
} from './types'
import {
  arrayBufferToBase64,
  getElementsByLocalName,
  getFirstElementByLocalName,
  getTextFromDescendants,
  inferMimeFromPath,
  resolveZipPath,
  toUint8Array,
} from './utils'
import { PreviewErrorView } from './PreviewErrorView'

const EMU_PER_PX = 9525

interface RelationshipMap {
  [relationshipId: string]: string
}

function getAttribute(element: Element | null, name: string): string | null {
  return element?.getAttribute(name) ?? null
}

function parseXml(xml: string): Document {
  return new DOMParser().parseFromString(xml, 'application/xml')
}

function parseRelationships(xml: string): RelationshipMap {
  const doc = parseXml(xml)
  const output: RelationshipMap = {}
  for (const relation of getElementsByLocalName(doc, 'Relationship')) {
    const id = relation.getAttribute('Id')
    const target = relation.getAttribute('Target')
    if (id && target) output[id] = target
  }
  return output
}

function parseColor(element: Element | null): string | null {
  const solidFill = element ? getFirstElementByLocalName(element, 'solidFill') : null
  if (!solidFill) return null
  const rgb = getFirstElementByLocalName(solidFill, 'srgbClr')?.getAttribute('val')
  return rgb ? `#${rgb}` : null
}

function parseTransform(element: Element | null, slideWidth: number, slideHeight: number) {
  const xfrm = element ? getFirstElementByLocalName(element, 'xfrm') : null
  const off = xfrm ? getFirstElementByLocalName(xfrm, 'off') : null
  const ext = xfrm ? getFirstElementByLocalName(xfrm, 'ext') : null

  const x = Number(getAttribute(off, 'x') ?? '0')
  const y = Number(getAttribute(off, 'y') ?? '0')
  const cx = Number(getAttribute(ext, 'cx') ?? '0')
  const cy = Number(getAttribute(ext, 'cy') ?? '0')

  return {
    xPct: slideWidth > 0 ? (x / slideWidth) * 100 : 0,
    yPct: slideHeight > 0 ? (y / slideHeight) * 100 : 0,
    widthPct: slideWidth > 0 ? (cx / slideWidth) * 100 : 0,
    heightPct: slideHeight > 0 ? (cy / slideHeight) * 100 : 0,
  }
}

function parseFontSize(element: Element | null): number {
  const runProps = element ? getFirstElementByLocalName(element, 'rPr') : null
  const size = Number(getAttribute(runProps, 'sz') ?? '2400')
  return Math.max(12, size / 100)
}

async function parsePptxDeck(bytes: ArrayBuffer): Promise<PptxDeckData> {
  const zip = await JSZip.loadAsync(toUint8Array(bytes))
  const presentationXml = await zip.file('ppt/presentation.xml')?.async('string')
  if (!presentationXml) {
    throw new Error('Missing presentation.xml')
  }

  const presentationDoc = parseXml(presentationXml)
  const slideSize = getFirstElementByLocalName(presentationDoc, 'sldSz')
  const slideWidth = Number(getAttribute(slideSize, 'cx') ?? '0')
  const slideHeight = Number(getAttribute(slideSize, 'cy') ?? '0')

  const presentationRelsXml = await zip.file('ppt/_rels/presentation.xml.rels')?.async('string')
  const presentationRels = presentationRelsXml ? parseRelationships(presentationRelsXml) : {}
  const slideIds = getElementsByLocalName(presentationDoc, 'sldId')

  const slides: PptxSlideData[] = []

  for (let index = 0; index < slideIds.length; index += 1) {
    const slideRelationId =
      slideIds[index]?.getAttribute('r:id') ??
      slideIds[index]?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')
    if (!slideRelationId) continue

    const relativeSlidePath = presentationRels[slideRelationId]
    if (!relativeSlidePath) continue

    const slidePath = resolveZipPath('ppt/presentation.xml', relativeSlidePath)
    const slideXml = await zip.file(slidePath)?.async('string')
    if (!slideXml) continue

    const slideDoc = parseXml(slideXml)
    const slideRelsPath = slidePath.replace('slides/', 'slides/_rels/') + '.rels'
    const slideRelsXml = await zip.file(slideRelsPath)?.async('string')
    const slideRels = slideRelsXml ? parseRelationships(slideRelsXml) : {}
    const blocks: PptxSlideBlock[] = []

    for (const shape of getElementsByLocalName(slideDoc, 'sp')) {
      const text = getTextFromDescendants(shape)
      if (!text) continue
      const transform = parseTransform(getFirstElementByLocalName(shape, 'spPr'), slideWidth, slideHeight)
      blocks.push({
        id: `${index}-text-${blocks.length}`,
        kind: 'text',
        text,
        fontSizePx: parseFontSize(shape),
        color: parseColor(getFirstElementByLocalName(shape, 'txBody')),
        fill: parseColor(getFirstElementByLocalName(shape, 'spPr')),
        ...transform,
      })
    }

    for (const picture of getElementsByLocalName(slideDoc, 'pic')) {
      const transform = parseTransform(getFirstElementByLocalName(picture, 'spPr'), slideWidth, slideHeight)
      const blip = getFirstElementByLocalName(picture, 'blip')
      const embedId =
        blip?.getAttribute('r:embed') ??
        blip?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed')
      if (!embedId) continue

      const relativeImagePath = slideRels[embedId]
      if (!relativeImagePath) continue

      const imagePath = resolveZipPath(slidePath, relativeImagePath)
      const imageFile = zip.file(imagePath)
      if (!imageFile) continue

      const imageBytes = await imageFile.async('arraybuffer')
      blocks.push({
        id: `${index}-image-${blocks.length}`,
        kind: 'image',
        dataUrl: `data:${inferMimeFromPath(imagePath)};base64,${arrayBufferToBase64(imageBytes)}`,
        ...transform,
      })
    }

    for (const frame of getElementsByLocalName(slideDoc, 'graphicFrame')) {
      const table = getFirstElementByLocalName(frame, 'tbl')
      if (!table) continue

      const rows = getElementsByLocalName(table, 'tr').map((row) =>
        getElementsByLocalName(row, 'tc').map((cell) => getTextFromDescendants(cell))
      )
      if (!rows.length) continue

      const transform = parseTransform(frame, slideWidth, slideHeight)
      blocks.push({
        id: `${index}-table-${blocks.length}`,
        kind: 'table',
        rows,
        ...transform,
      })
    }

    const titleShape = getElementsByLocalName(slideDoc, 'sp').find((shape) => {
      const placeholder = getFirstElementByLocalName(shape, 'ph')
      return placeholder?.getAttribute('type') === 'title'
    })

    slides.push({
      id: `${index + 1}`,
      title: titleShape ? getTextFromDescendants(titleShape) : `Slide ${index + 1}`,
      background: parseColor(getFirstElementByLocalName(slideDoc, 'bgPr')),
      blocks,
    })
  }

  return {
    width: Math.max(1, slideWidth / EMU_PER_PX),
    height: Math.max(1, slideHeight / EMU_PER_PX),
    slides,
  }
}

function SlideBlockView({ block }: { block: PptxSlideBlock }) {
  const style = {
    left: `${block.xPct}%`,
    top: `${block.yPct}%`,
    width: `${block.widthPct}%`,
    height: `${block.heightPct}%`,
    position: 'absolute' as const,
  }

  if (block.kind === 'image') {
    return (
      <img
        src={block.dataUrl}
        alt=""
        style={style}
        className="object-contain overflow-hidden rounded-sm"
      />
    )
  }

  if (block.kind === 'table') {
    return (
      <div style={style} className="overflow-hidden rounded-md border border-neutral-200 bg-white/90">
        <table className="w-full text-[10px] border-collapse">
          <tbody>
            {block.rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, cellIndex) => (
                  <td
                    key={cellIndex}
                    className="border border-neutral-200 px-1.5 py-1 align-top text-neutral-800"
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  return (
    <div
      style={{
        ...style,
        fontSize: `${block.fontSizePx}px`,
        color: block.color ?? '#111827',
        background: block.fill ?? 'transparent',
      }}
      className="overflow-hidden whitespace-pre-wrap rounded-sm px-1 py-0.5"
    >
      {block.text}
    </div>
  )
}

export function PptxFlatPreviewPane({ source }: PreviewFormatProps) {
  const [deck, setDeck] = useState<PptxDeckData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [activeSlideId, setActiveSlideId] = useState<string>('1')

  const bytes = useMemo(() => source.bytes, [source.bytes])

  useEffect(() => {
    let cancelled = false
    void parsePptxDeck(bytes)
      .then((nextDeck) => {
        if (cancelled) return
        setDeck(nextDeck)
        setError(null)
        setActiveSlideId(nextDeck.slides[0]?.id ?? '1')
      })
      .catch((nextError: Error) => {
        if (cancelled) return
        setDeck(null)
        setError(nextError.message)
      })

    return () => {
      cancelled = true
    }
  }, [bytes])

  if (error) {
    return <PreviewErrorView message={error} />
  }

  if (!deck) {
    return (
      <div className="h-full flex items-center justify-center bg-surface">
        <div className="text-sm text-muted-text">Preparing slide preview...</div>
      </div>
    )
  }

  const activeSlide = deck.slides.find((slide) => slide.id === activeSlideId) ?? deck.slides[0]
  if (!activeSlide) {
    return <PreviewErrorView message="This presentation does not contain any slides." />
  }

  return (
    <div className="h-full flex bg-[#e9e5db]">
      <aside className="w-56 shrink-0 border-r border-black/8 bg-white/60 backdrop-blur overflow-auto p-3 space-y-3">
        {deck.slides.map((slide, index) => (
          <button
            key={slide.id}
            type="button"
            onClick={() => setActiveSlideId(slide.id)}
            className={
              slide.id === activeSlide.id
                ? 'w-full rounded-xl border border-maek-red/20 bg-white px-3 py-3 text-left shadow-sm'
                : 'w-full rounded-xl border border-transparent bg-white/70 px-3 py-3 text-left hover:border-border-gray transition-colors'
            }
          >
            <div className="text-[10px] uppercase tracking-[0.18em] text-muted-text">Slide {index + 1}</div>
            <div className="mt-1 text-sm text-neutral-ink line-clamp-2">
              {slide.title || `Slide ${index + 1}`}
            </div>
          </button>
        ))}
      </aside>

      <div className="flex-1 overflow-auto p-6">
        <div
          className="mx-auto relative rounded-[28px] border border-black/8 bg-white shadow-[0_30px_80px_rgba(31,41,55,0.12)] overflow-hidden"
          style={{
            width: `${deck.width}px`,
            height: `${deck.height}px`,
            background: activeSlide.background ?? '#ffffff',
          }}
        >
          {activeSlide.blocks.map((block) => (
            <SlideBlockView key={block.id} block={block} />
          ))}
        </div>
      </div>
    </div>
  )
}
