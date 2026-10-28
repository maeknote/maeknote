import { useEffect, useId, useMemo, useState, type CSSProperties, type ReactElement } from 'react'
import type {
  PptxDeckData,
  PptxParagraph,
  PptxSlideBlock,
  PptxSlideShapeBlock,
  PreviewFormatProps
} from './types'
import { parsePptxDeck } from './pptxParser'
import { PreviewErrorView } from './PreviewErrorView'
import { PreviewSurface } from './PreviewSurface'
import { useAnchoredPreviewZoom } from './useAnchoredPreviewZoom'
import { usePagedPreviewNavigation } from './usePagedPreviewNavigation'
import { DocumentViewer } from './DocumentViewer'
import { useTabPreviewScale } from '../../hooks/useTabPreviewScale'
import { stringBytes, useReportRenderBytes } from './previewResources'

const MIN_SCALE = 0.6
const MAX_SCALE = 2.4

function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value))
}

function blockBoxStyle(block: PptxSlideBlock): CSSProperties {
  return {
    left: `${block.xPct}%`,
    top: `${block.yPct}%`,
    width: `${block.widthPct}%`,
    height: `${block.heightPct}%`,
    position: 'absolute'
  }
}

function ParagraphView({ paragraph }: { paragraph: PptxParagraph }): ReactElement {
  const { bullet, indentPx } = paragraph
  const firstRun = paragraph.runs[0]
  const hanging = bullet !== null && indentPx < 0

  return (
    <div
      style={{
        textAlign: paragraph.align,
        paddingLeft: `${paragraph.marginLeftPx}px`,
        // A hanging bullet sits in the negative indent; otherwise indent the first line.
        textIndent: hanging ? undefined : `${indentPx}px`,
        lineHeight: paragraph.lineHeight,
        marginTop: paragraph.spaceBeforePx ? `${paragraph.spaceBeforePx}px` : undefined,
        fontSize: `${paragraph.fontSizePx}px`
      }}
    >
      {bullet !== null && (
        <span
          style={{
            display: 'inline-block',
            width: hanging ? `${-indentPx}px` : undefined,
            marginLeft: hanging ? `${indentPx}px` : undefined,
            marginRight: hanging ? undefined : '0.4em',
            textIndent: 0,
            color: paragraph.bulletColor ?? firstRun?.color,
            fontSize: `${firstRun?.fontSizePx ?? paragraph.fontSizePx}px`,
            fontFamily: firstRun?.fontFamily ?? undefined
          }}
        >
          {bullet}
        </span>
      )}
      {paragraph.runs.length === 0
        ? ' '
        : paragraph.runs.map((run, index) => (
            <span
              key={index}
              style={{
                fontWeight: run.bold ? 700 : 400,
                fontStyle: run.italic ? 'italic' : undefined,
                textDecoration: run.underline ? 'underline' : undefined,
                color: run.color,
                fontSize: `${run.fontSizePx}px`,
                fontFamily: run.fontFamily ?? undefined
              }}
            >
              {run.text}
            </span>
          ))}
    </div>
  )
}

const ANCHOR_JUSTIFY: Record<PptxSlideShapeBlock['anchor'], CSSProperties['justifyContent']> = {
  top: 'flex-start',
  middle: 'center',
  bottom: 'flex-end'
}

function ShapeBlockView({ block }: { block: PptxSlideShapeBlock }): ReactElement {
  const markerId = useId().replace(/:/g, '')
  const { geometry, stroke } = block
  const flip = `scale(${block.flipH ? -1 : 1}, ${block.flipV ? -1 : 1})`

  return (
    <div
      style={{
        ...blockBoxStyle(block),
        transform: block.rotationDeg ? `rotate(${block.rotationDeg}deg)` : undefined
      }}
    >
      {geometry && (
        <svg
          width="100%"
          height="100%"
          style={{
            position: 'absolute',
            inset: 0,
            // A 0×0 <svg> is not rendered at all; horizontal/vertical lines have a zero side.
            minWidth: 1,
            minHeight: 1,
            overflow: 'visible',
            transform: block.flipH || block.flipV ? flip : undefined
          }}
        >
          {stroke && (stroke.headArrow || stroke.tailArrow) && (
            <defs>
              <marker
                id={markerId}
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="4"
                markerHeight="4"
                orient="auto-start-reverse"
              >
                <path d="M0 0 L10 5 L0 10 Z" fill={stroke.color} />
              </marker>
            </defs>
          )}
          <path
            d={geometry.d}
            fill={geometry.closed ? (block.fill ?? 'none') : 'none'}
            stroke={stroke?.color ?? 'none'}
            strokeWidth={stroke?.widthPx ?? 0}
            strokeDasharray={
              stroke?.dashed
                ? `${(stroke.widthPx || 1) * 4} ${(stroke.widthPx || 1) * 3}`
                : undefined
            }
            markerStart={stroke?.headArrow ? `url(#${markerId})` : undefined}
            markerEnd={stroke?.tailArrow ? `url(#${markerId})` : undefined}
          />
        </svg>
      )}
      {block.paragraphs.length > 0 && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: ANCHOR_JUSTIFY[block.anchor],
            padding: `${block.insetsPx.top}px ${block.insetsPx.right}px ${block.insetsPx.bottom}px ${block.insetsPx.left}px`,
            whiteSpace: block.wrap ? 'pre-wrap' : 'pre',
            overflowWrap: 'break-word'
          }}
        >
          {block.paragraphs.map((paragraph, index) => (
            <ParagraphView key={index} paragraph={paragraph} />
          ))}
        </div>
      )}
    </div>
  )
}

function SlideBlockView({ block }: { block: PptxSlideBlock }): ReactElement {
  if (block.kind === 'shape') {
    return <ShapeBlockView block={block} />
  }

  if (block.kind === 'image') {
    return (
      <img
        src={block.dataUrl}
        alt=""
        style={blockBoxStyle(block)}
        className="object-contain overflow-hidden rounded-sm"
      />
    )
  }

  return (
    <div
      style={blockBoxStyle(block)}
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

function blockBytes(block: PptxSlideBlock): number {
  if (block.kind === 'image') return stringBytes(block.dataUrl)
  if (block.kind === 'shape') return stringBytes(block.text) + stringBytes(block.geometry?.d ?? '')
  return block.rows.flat().reduce((cells, cell) => cells + stringBytes(cell), 0)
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
          total + slide.blocks.reduce((blockTotal, block) => blockTotal + blockBytes(block), 0),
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
      backgroundClassName="preview-gutter"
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
