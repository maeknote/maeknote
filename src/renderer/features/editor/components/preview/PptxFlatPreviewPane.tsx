import { useEffect, useMemo, useState, type ReactElement } from 'react'
import JSZip from 'jszip'
import type { PptxDeckData, PptxSlideBlock, PptxSlideData, PreviewFormatProps } from './types'
import {
  arrayBufferToBase64,
  getElementsByLocalName,
  getFirstElementByLocalName,
  getTextFromDescendants,
  inferMimeFromPath,
  resolveZipPath,
  toUint8Array
} from './utils'
import { PreviewErrorView } from './PreviewErrorView'
import { PreviewSurface } from './PreviewSurface'
import { useAnchoredPreviewZoom } from './useAnchoredPreviewZoom'
import { usePagedPreviewNavigation } from './usePagedPreviewNavigation'
import { DocumentViewer } from './DocumentViewer'
import { useTabPreviewScale } from '../../hooks/useTabPreviewScale'
import { stringBytes, useReportRenderBytes } from './previewResources'

const EMU_PER_PX = 9525
const MIN_SCALE = 0.6
const MAX_SCALE = 2.4

function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value))
}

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

function parseTransform(
  element: Element | null,
  slideWidth: number,
  slideHeight: number
): { xPct: number; yPct: number; widthPct: number; heightPct: number } {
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
    heightPct: slideHeight > 0 ? (cy / slideHeight) * 100 : 0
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
      slideIds[index]?.getAttributeNS(
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
        'id'
      )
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
      const transform = parseTransform(
        getFirstElementByLocalName(shape, 'spPr'),
        slideWidth,
        slideHeight
      )
      blocks.push({
        id: `${index}-text-${blocks.length}`,
        kind: 'text',
        text,
        fontSizePx: parseFontSize(shape),
        color: parseColor(getFirstElementByLocalName(shape, 'txBody')),
        fill: parseColor(getFirstElementByLocalName(shape, 'spPr')),
        ...transform
      })
    }

    for (const picture of getElementsByLocalName(slideDoc, 'pic')) {
      const transform = parseTransform(
        getFirstElementByLocalName(picture, 'spPr'),
        slideWidth,
        slideHeight
      )
      const blip = getFirstElementByLocalName(picture, 'blip')
      const embedId =
        blip?.getAttribute('r:embed') ??
        blip?.getAttributeNS(
          'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
          'embed'
        )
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
        ...transform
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
        ...transform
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
      blocks
    })
  }

  return {
    width: Math.max(1, slideWidth / EMU_PER_PX),
    height: Math.max(1, slideHeight / EMU_PER_PX),
    slides
  }
}

function SlideBlockView({ block }: { block: PptxSlideBlock }): ReactElement {
  const style = {
    left: `${block.xPct}%`,
    top: `${block.yPct}%`,
    width: `${block.widthPct}%`,
    height: `${block.heightPct}%`,
    position: 'absolute' as const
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
      <div
        style={style}
        className="overflow-hidden rounded-md border border-neutral-200 bg-white/90"
      >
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
        background: block.fill ?? 'transparent'
      }}
      className="overflow-hidden whitespace-pre-wrap rounded-sm px-1 py-0.5"
    >
      {block.text}
    </div>
  )
}

export function PptxFlatPreviewPane({ tab, source }: PreviewFormatProps): ReactElement {
  const [deck, setDeck] = useState<PptxDeckData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [scale, setScale] = useTabPreviewScale(tab.id)

  const bytes = useMemo(() => source.bytes, [source.bytes])
  const {
    itemInput,
    scrollContainerRef,
    setItemRef,
    setItemInput,
    startEditingItemInput,
    commitItemInput,
    handleItemInputKeyDown
  } = usePagedPreviewNavigation({
    itemCount: deck?.slides.length ?? 0,
    layoutVersion: scale,
    resetKey: bytes
  })

  useAnchoredPreviewZoom({ scrollContainerRef, scale, setScale, clampScale })

  const deckBytes = useMemo(
    () =>
      deck?.slides.reduce(
        (total, slide) =>
          total +
          slide.blocks.reduce(
            (blockTotal, block) =>
              blockTotal +
              (block.kind === 'image'
                ? stringBytes(block.dataUrl)
                : block.kind === 'text'
                  ? stringBytes(block.text)
                  : block.rows.flat().reduce((cells, cell) => cells + stringBytes(cell), 0)),
            0
          ),
        0
      ) ?? 0,
    [deck]
  )
  useReportRenderBytes(deckBytes)

  useEffect(() => {
    let cancelled = false
    void parsePptxDeck(bytes)
      .then((nextDeck) => {
        if (cancelled) return
        setDeck(nextDeck)
        setError(null)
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

  if (!deck.slides.length) {
    return <PreviewErrorView message="This presentation does not contain any slides." />
  }

  return (
    <DocumentViewer
      scrollContainerRef={scrollContainerRef}
      tabId={tab.id}
      itemNavigation={{
        totalItems: deck.slides.length,
        itemInput,
        inputAriaLabel: 'Current slide',
        onItemInputChange: setItemInput,
        onItemInputFocus: startEditingItemInput,
        onItemInputBlur: commitItemInput,
        onItemInputKeyDown: handleItemInputKeyDown
      }}
      zoom={{
        scale,
        onZoomOut: () => setScale((value) => clampScale(value - 0.1)),
        onZoomIn: () => setScale((value) => clampScale(value + 0.1))
      }}
    >
      {deck.slides.map((slide, index) => (
        <div
          key={slide.id}
          ref={(element) => {
            setItemRef(index, element)
          }}
        >
          <PreviewSurface
            className="relative"
            style={{
              width: `${deck.width * scale}px`,
              height: `${deck.height * scale}px`
            }}
          >
            <div
              className="relative overflow-hidden"
              style={{
                width: `${deck.width}px`,
                height: `${deck.height}px`,
                background: slide.background ?? '#ffffff',
                transform: `scale(${scale})`,
                transformOrigin: 'top left'
              }}
            >
              {slide.blocks.map((block) => (
                <SlideBlockView key={block.id} block={block} />
              ))}
            </div>
          </PreviewSurface>
        </div>
      ))}
    </DocumentViewer>
  )
}
