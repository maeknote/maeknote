/**
 * PPTX -> flat slide model for the preview pane.
 *
 * Walks each slide's shape tree in drawing order and resolves what a reader
 * needs to see: positioned shapes (preset geometry, fill, outline), rich
 * paragraphs (runs, alignment, bullets), pictures and tables. Text styles,
 * bullets and colors are inherited the PowerPoint way:
 * paragraph -> shape list style -> layout placeholder -> master placeholder ->
 * master text styles, with theme colors resolved through the master color map.
 */
import JSZip from 'jszip'
import type {
  PptxDeckData,
  PptxParagraph,
  PptxShapeStroke,
  PptxSlideBlock,
  PptxSlideData,
  PptxSlideShapeBlock,
  PptxTextRun
} from './types'
import {
  arrayBufferToBase64,
  getElementsByLocalName,
  getFirstElementByLocalName,
  getTextFromDescendants,
  inferMimeFromPath,
  resolveZipPath,
  toUint8Array
} from './utils'
import {
  placeholderMatches,
  resolveTransform,
  type PlaceholderKey,
  type PlaceholderShape,
  type Transform
} from './pptxModel'
import { applyColorModifiers, type ColorModifier } from './pptxColor'
import {
  autoNumberLabel,
  normalizeBulletChar,
  presetGeometry,
  type AdjustValues
} from './pptxGeometry'

const EMU_PER_PX = 9525
const PX_PER_PT = 96 / 72
const DEFAULT_FONT_PT = 18
const DEFAULT_TEXT_COLOR = '#000000'
const BASE_LINE_HEIGHT = 1.2
const NS_RELATIONSHIPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

// --- XML helpers -------------------------------------------------------------

function parseXml(xml: string): Document {
  return new DOMParser().parseFromString(xml, 'application/xml')
}

function child(element: Element | null | undefined, name: string): Element | null {
  if (!element) return null
  for (const node of Array.from(element.children)) {
    if (node.localName === name) return node
  }
  return null
}

function numberAttr(element: Element | null | undefined, name: string): number | null {
  const raw = element?.getAttribute(name)
  if (raw == null || raw === '') return null
  const value = Number(raw)
  return Number.isFinite(value) ? value : null
}

function boolAttr(element: Element | null | undefined, name: string): boolean | null {
  const raw = element?.getAttribute(name)
  if (raw == null) return null
  return raw === '1' || raw === 'true'
}

function relationshipAttr(element: Element | null, name: string): string | null {
  return (
    element?.getAttribute(`r:${name}`) ?? element?.getAttributeNS(NS_RELATIONSHIPS, name) ?? null
  )
}

function parseRelationships(xml: string): Record<string, string> {
  const output: Record<string, string> = {}
  for (const relation of getElementsByLocalName(parseXml(xml), 'Relationship')) {
    const id = relation.getAttribute('Id')
    const target = relation.getAttribute('Target')
    if (id && target) output[id] = target
  }
  return output
}

/** Follow a part's relationships to a related part path by relationship type suffix. */
async function relatedPartPath(
  zip: JSZip,
  partPath: string,
  typeSuffix: string
): Promise<string | null> {
  const relsPath = partPath.replace(/([^/]+)$/, '_rels/$1.rels')
  const relsXml = await zip.file(relsPath)?.async('string')
  if (!relsXml) return null
  for (const relation of getElementsByLocalName(parseXml(relsXml), 'Relationship')) {
    const type = relation.getAttribute('Type') ?? ''
    const target = relation.getAttribute('Target')
    if (target && type.endsWith(typeSuffix)) return resolveZipPath(partPath, target)
  }
  return null
}

async function loadXml(zip: JSZip, path: string | null): Promise<Document | null> {
  if (!path) return null
  const xml = await zip.file(path)?.async('string')
  return xml ? parseXml(xml) : null
}

// --- Theme and colors --------------------------------------------------------

interface ThemeInfo {
  /** Scheme slot (dk1, lt1, accent1, ...) -> 6-digit hex without '#'. */
  colors: Record<string, string>
  majorFonts: string[]
  minorFonts: string[]
}

interface ColorContext {
  theme: ThemeInfo
  /** Master `p:clrMap`: logical name (tx1, bg1, ...) -> scheme slot. */
  colorMap: Record<string, string>
}

const COLOR_TAGS = new Set(['srgbClr', 'schemeClr', 'sysClr', 'prstClr'])
const PRESET_COLORS: Record<string, string> = {
  black: '000000',
  white: 'FFFFFF',
  red: 'FF0000',
  green: '008000',
  blue: '0000FF',
  yellow: 'FFFF00',
  gray: '808080',
  orange: 'FFA500'
}
const DEFAULT_COLOR_MAP: Record<string, string> = {
  tx1: 'dk1',
  bg1: 'lt1',
  tx2: 'dk2',
  bg2: 'lt2'
}

function themeFonts(fontGroup: Element | null): string[] {
  if (!fontGroup) return []
  const names = [
    child(fontGroup, 'latin')?.getAttribute('typeface'),
    child(fontGroup, 'ea')?.getAttribute('typeface'),
    Array.from(fontGroup.children)
      .find((node) => node.localName === 'font' && node.getAttribute('script') === 'Hang')
      ?.getAttribute('typeface')
  ]
  return names.filter((name): name is string => Boolean(name))
}

function readTheme(doc: Document | null): ThemeInfo {
  const colors: Record<string, string> = {}
  const scheme = doc ? getFirstElementByLocalName(doc, 'clrScheme') : null
  for (const slot of Array.from(scheme?.children ?? [])) {
    const hex =
      child(slot, 'srgbClr')?.getAttribute('val') ?? child(slot, 'sysClr')?.getAttribute('lastClr')
    if (hex) colors[slot.localName] = hex
  }
  const fontScheme = doc ? getFirstElementByLocalName(doc, 'fontScheme') : null
  return {
    colors,
    majorFonts: themeFonts(child(fontScheme, 'majorFont')),
    minorFonts: themeFonts(child(fontScheme, 'minorFont'))
  }
}

function readColorMap(masterDoc: Document | null): Record<string, string> {
  const clrMap = masterDoc ? getFirstElementByLocalName(masterDoc, 'clrMap') : null
  const output: Record<string, string> = { ...DEFAULT_COLOR_MAP }
  for (const attribute of Array.from(clrMap?.attributes ?? [])) {
    output[attribute.localName] = attribute.value
  }
  return output
}

/** Resolve the first color element directly under `container` to a CSS color. */
function resolveColor(container: Element | null, ctx: ColorContext): string | null {
  const colorElement = Array.from(container?.children ?? []).find((node) =>
    COLOR_TAGS.has(node.localName)
  )
  if (!colorElement) return null

  const value = colorElement.getAttribute('val') ?? ''
  let hex: string | null = null
  switch (colorElement.localName) {
    case 'srgbClr':
      hex = value
      break
    case 'sysClr':
      hex = colorElement.getAttribute('lastClr') ?? (value === 'window' ? 'FFFFFF' : '000000')
      break
    case 'prstClr':
      hex = PRESET_COLORS[value] ?? null
      break
    case 'schemeClr':
      hex = ctx.theme.colors[ctx.colorMap[value] ?? value] ?? null
      break
  }
  if (!hex) return null

  const modifiers: ColorModifier[] = Array.from(colorElement.children).map((node) => ({
    name: node.localName,
    value: (numberAttr(node, 'val') ?? 100000) / 100000
  }))
  return applyColorModifiers(hex, modifiers)
}

/**
 * Read a fill from a property element (`spPr`, `bgPr`, `ln`, `rPr`, ...).
 * Returns undefined when no fill is specified (so callers can fall back to
 * style references), null for "no fill", or a CSS color. `grpFill` takes the
 * enclosing group's fill.
 */
function readFill(
  properties: Element | null,
  ctx: ColorContext,
  groupFill: string | null = null
): string | null | undefined {
  if (!properties) return undefined
  if (child(properties, 'noFill')) return null
  if (child(properties, 'grpFill')) return groupFill
  const solid = child(properties, 'solidFill')
  if (solid) return resolveColor(solid, ctx)
  const gradient = child(properties, 'gradFill')
  if (gradient) {
    // Approximate a gradient by its first stop.
    const firstStop = getFirstElementByLocalName(gradient, 'gs')
    return firstStop ? resolveColor(firstStop, ctx) : null
  }
  if (child(properties, 'blipFill') || child(properties, 'pattFill')) return null
  return undefined
}

/** Color of a `p:style` reference (fillRef/lnRef/fontRef), when it is active. */
function styleRefColor(shape: Element, refName: string, ctx: ColorContext): string | null {
  const ref = child(child(shape, 'style'), refName)
  if (!ref) return null
  if (refName !== 'fontRef' && (numberAttr(ref, 'idx') ?? 0) === 0) return null
  return resolveColor(ref, ctx)
}

// --- Geometry ----------------------------------------------------------------

/** Parse a shape container's own `a:xfrm` into EMU coordinates, or null. */
function readRawTransform(element: Element | null): Transform | null {
  const xfrm = element ? getFirstElementByLocalName(element, 'xfrm') : null
  const off = xfrm ? getFirstElementByLocalName(xfrm, 'off') : null
  const ext = xfrm ? getFirstElementByLocalName(xfrm, 'ext') : null
  if (!off && !ext) return null
  return {
    x: numberAttr(off, 'x') ?? 0,
    y: numberAttr(off, 'y') ?? 0,
    cx: numberAttr(ext, 'cx') ?? 0,
    cy: numberAttr(ext, 'cy') ?? 0
  }
}

/** Placeholder type/idx for a shape, read from its `p:nvSpPr/p:nvPr/p:ph`. */
function readPlaceholderKey(shape: Element): PlaceholderKey | null {
  const ph = getFirstElementByLocalName(shape, 'ph')
  if (!ph) return null
  return {
    type: ph.getAttribute('type') ?? undefined,
    idx: ph.getAttribute('idx') ?? undefined
  }
}

interface PlaceholderEntry extends PlaceholderShape {
  element: Element
}

function collectPlaceholders(doc: Document | null): PlaceholderEntry[] {
  if (!doc) return []
  const entries: PlaceholderEntry[] = []
  for (const sp of getElementsByLocalName(doc, 'sp')) {
    const ph = readPlaceholderKey(sp)
    if (!ph) continue
    entries.push({ ph, xfrm: readRawTransform(child(sp, 'spPr')), element: sp })
  }
  return entries
}

function placeholderFamily(type: string | undefined): string {
  if (type === 'title' || type === 'ctrTitle') return 'title'
  if (!type || type === 'body' || type === 'subTitle' || type === 'obj') return 'body'
  return type
}

/** Find the layout/master placeholder a slide placeholder inherits from. */
function findPlaceholder(entries: PlaceholderEntry[], ph: PlaceholderKey): Element | null {
  return (
    entries.find((entry) => placeholderMatches(ph, entry.ph))?.element ??
    entries.find((entry) => (entry.ph.type ?? 'body') === (ph.type ?? 'body'))?.element ??
    entries.find((entry) => placeholderFamily(entry.ph.type) === placeholderFamily(ph.type))
      ?.element ??
    null
  )
}

function emuToPct(
  transform: Transform,
  slideWidth: number,
  slideHeight: number
): { xPct: number; yPct: number; widthPct: number; heightPct: number } {
  return {
    xPct: slideWidth > 0 ? (transform.x / slideWidth) * 100 : 0,
    yPct: slideHeight > 0 ? (transform.y / slideHeight) * 100 : 0,
    widthPct: slideWidth > 0 ? (transform.cx / slideWidth) * 100 : 0,
    heightPct: slideHeight > 0 ? (transform.cy / slideHeight) * 100 : 0
  }
}

function readAdjustValues(prstGeom: Element): AdjustValues {
  const values: AdjustValues = {}
  for (const guide of getElementsByLocalName(prstGeom, 'gd')) {
    const name = guide.getAttribute('name')
    const match = /^val\s+(-?\d+)/.exec(guide.getAttribute('fmla') ?? '')
    if (name && match) values[name] = Number(match[1])
  }
  return values
}

type TransformMapper = (transform: Transform) => Transform

/** Map a group's child coordinate space (`chOff`/`chExt`) into its parent space. */
function groupMapper(group: Element, parent: TransformMapper): TransformMapper {
  const xfrm = child(child(group, 'grpSpPr'), 'xfrm')
  const off = child(xfrm, 'off')
  const ext = child(xfrm, 'ext')
  const chOff = child(xfrm, 'chOff')
  const chExt = child(xfrm, 'chExt')
  if (!off || !ext || !chOff || !chExt) return parent

  const x = numberAttr(off, 'x') ?? 0
  const y = numberAttr(off, 'y') ?? 0
  const childX = numberAttr(chOff, 'x') ?? 0
  const childY = numberAttr(chOff, 'y') ?? 0
  const childW = numberAttr(chExt, 'cx') ?? 0
  const childH = numberAttr(chExt, 'cy') ?? 0
  const scaleX = childW > 0 ? (numberAttr(ext, 'cx') ?? 0) / childW : 1
  const scaleY = childH > 0 ? (numberAttr(ext, 'cy') ?? 0) / childH : 1

  return (transform) =>
    parent({
      x: x + (transform.x - childX) * scaleX,
      y: y + (transform.y - childY) * scaleY,
      cx: transform.cx * scaleX,
      cy: transform.cy * scaleY
    })
}

// --- Text --------------------------------------------------------------------

interface TextStyleChain {
  /** List-style containers (lstStyle / txStyles entries), highest priority first. */
  listStyles: Element[]
  /** `a:bodyPr` elements, highest priority first. */
  bodyProps: Element[]
  isTitle: boolean
  /** Text color from the shape's `p:style/a:fontRef`, if any. */
  fontRefColor: string | null
}

interface SlideContext {
  ctx: ColorContext
  layoutPlaceholders: PlaceholderEntry[]
  masterPlaceholders: PlaceholderEntry[]
  masterTextStyles: Element | null
  inheritanceChain: PlaceholderShape[][]
}

function buildTextStyleChain(
  shape: Element,
  ph: PlaceholderKey | null,
  slide: SlideContext
): TextStyleChain {
  const txBody = child(shape, 'txBody')
  const listStyles: Element[] = []
  const bodyProps: Element[] = []
  const pushList = (element: Element | null): void => {
    if (element) listStyles.push(element)
  }
  const pushBody = (element: Element | null): void => {
    if (element) bodyProps.push(element)
  }

  pushList(child(txBody, 'lstStyle'))
  pushBody(child(txBody, 'bodyPr'))

  const family = ph ? placeholderFamily(ph.type) : null
  if (ph) {
    const layoutPh = findPlaceholder(slide.layoutPlaceholders, ph)
    const masterPh = findPlaceholder(slide.masterPlaceholders, ph)
    for (const inherited of [layoutPh, masterPh]) {
      const inheritedBody = child(inherited, 'txBody')
      pushList(child(inheritedBody, 'lstStyle'))
      pushBody(child(inheritedBody, 'bodyPr'))
    }
  }

  const masterStyleName =
    family === 'title' ? 'titleStyle' : family === 'body' ? 'bodyStyle' : 'otherStyle'
  pushList(child(slide.masterTextStyles, masterStyleName))

  return {
    listStyles,
    bodyProps,
    isTitle: family === 'title',
    fontRefColor: styleRefColor(shape, 'fontRef', slide.ctx)
  }
}

/** Paragraph-property elements for a level: the paragraph's own pPr first, then the chain. */
function levelProps(pPr: Element | null, chain: TextStyleChain, level: number): Element[] {
  const name = `lvl${level + 1}pPr`
  const output: Element[] = []
  if (pPr) output.push(pPr)
  for (const listStyle of chain.listStyles) {
    const props = child(listStyle, name)
    if (props) output.push(props)
  }
  return output
}

function firstAttr(elements: Element[], name: string): string | null {
  for (const element of elements) {
    const value = element.getAttribute(name)
    if (value != null) return value
  }
  return null
}

function resolveTypeface(typeface: string, theme: ThemeInfo): string[] {
  if (typeface.startsWith('+mj')) return theme.majorFonts
  if (typeface.startsWith('+mn')) return theme.minorFonts
  return [typeface]
}

function fontFamilyCss(names: string[]): string | null {
  const unique = Array.from(new Set(names.filter(Boolean)))
  if (!unique.length) return null
  return [...unique.map((name) => `"${name.replace(/"/g, '')}"`), 'sans-serif'].join(', ')
}

interface ParagraphOptions {
  chain: TextStyleChain
  ctx: ColorContext
  fontScale: number
}

function resolveRun(
  text: string,
  rPr: Element | null,
  inherited: Element[],
  options: ParagraphOptions
): PptxTextRun {
  const sources = [rPr, ...inherited].filter((element): element is Element => Boolean(element))
  const sizeHundredths = sources.map((element) => numberAttr(element, 'sz')).find((v) => v != null)
  const fontPt =
    (sizeHundredths != null ? sizeHundredths / 100 : DEFAULT_FONT_PT) * options.fontScale

  let color: string | null | undefined
  for (const element of sources) {
    color = readFill(element, options.ctx)
    if (color !== undefined) break
  }

  const typefaces: string[] = []
  for (const element of sources) {
    for (const tag of ['latin', 'ea']) {
      const typeface = child(element, tag)?.getAttribute('typeface')
      if (typeface) typefaces.push(...resolveTypeface(typeface, options.ctx.theme))
    }
    if (typefaces.length) break
  }
  const themeDefault = options.chain.isTitle
    ? options.ctx.theme.majorFonts
    : options.ctx.theme.minorFonts

  const underline = sources.map((element) => element.getAttribute('u')).find((v) => v != null)
  return {
    text,
    bold: sources.map((element) => boolAttr(element, 'b')).find((v) => v != null) ?? false,
    italic: sources.map((element) => boolAttr(element, 'i')).find((v) => v != null) ?? false,
    underline: underline != null && underline !== 'none',
    color: color ?? options.chain.fontRefColor ?? DEFAULT_TEXT_COLOR,
    fontSizePx: fontPt * PX_PER_PT,
    fontFamily: fontFamilyCss([...typefaces, ...themeDefault])
  }
}

interface NumberingState {
  counters: number[]
  types: Array<string | null>
}

function parseParagraph(
  paragraph: Element,
  options: ParagraphOptions,
  numbering: NumberingState
): PptxParagraph {
  const pPr = child(paragraph, 'pPr')
  const level = Math.min(8, Math.max(0, numberAttr(pPr, 'lvl') ?? 0))
  const props = levelProps(pPr, options.chain, level)
  const defaultRunProps = props
    .map((element) => child(element, 'defRPr'))
    .filter((element): element is Element => Boolean(element))

  const runs: PptxTextRun[] = []
  for (const node of Array.from(paragraph.children)) {
    if (node.localName === 'r' || node.localName === 'fld') {
      const text = child(node, 't')?.textContent ?? ''
      if (text) runs.push(resolveRun(text, child(node, 'rPr'), defaultRunProps, options))
    } else if (node.localName === 'br') {
      runs.push(resolveRun('\n', child(node, 'rPr'), defaultRunProps, options))
    }
  }

  const sizeSource =
    runs[0] ?? resolveRun('', child(paragraph, 'endParaRPr'), defaultRunProps, options)
  const hasText = runs.some((run) => run.text.trim().length > 0)

  // Bullets: the first element in the chain that says anything about bullets decides.
  const bulletOwner = props.find(
    (element) =>
      child(element, 'buNone') ||
      child(element, 'buChar') ||
      child(element, 'buAutoNum') ||
      child(element, 'buBlip')
  )
  const autoNum = child(bulletOwner, 'buAutoNum')

  // Reset deeper numbering when a shallower paragraph appears.
  numbering.counters.length = Math.min(numbering.counters.length, level + 1)
  numbering.types.length = Math.min(numbering.types.length, level + 1)

  let bullet: string | null = null
  if (autoNum) {
    // Empty paragraphs neither draw a number nor break the sequence.
    if (hasText) {
      const type = autoNum.getAttribute('type') ?? 'arabicPeriod'
      const startAt = numberAttr(autoNum, 'startAt') ?? 1
      const continues = numbering.types[level] === type
      numbering.counters[level] = continues
        ? (numbering.counters[level] ?? startAt - 1) + 1
        : startAt
      numbering.types[level] = type
      bullet = autoNumberLabel(type, numbering.counters[level])
    }
  } else {
    numbering.types[level] = null
    const bulletChar = child(bulletOwner, 'buChar')
    if (bulletChar && hasText) {
      const bulletFont = props.map((element) => child(element, 'buFont')).find(Boolean)
      bullet = normalizeBulletChar(
        bulletChar.getAttribute('char') ?? '•',
        bulletFont?.getAttribute('typeface') ?? null
      )
    } else if (child(bulletOwner, 'buBlip') && hasText) {
      bullet = '•'
    }
  }

  const bulletColorOwner = props.map((element) => child(element, 'buClr')).find(Boolean) ?? null
  const algn = firstAttr(props, 'algn')
  const lineSpacingPct = props
    .map((element) => numberAttr(child(child(element, 'lnSpc'), 'spcPct'), 'val'))
    .find((v) => v != null)
  const spaceBeforePts = props
    .map((element) => numberAttr(child(child(element, 'spcBef'), 'spcPts'), 'val'))
    .find((v) => v != null)

  return {
    runs,
    align:
      algn === 'ctr'
        ? 'center'
        : algn === 'r'
          ? 'right'
          : algn === 'just' || algn === 'dist'
            ? 'justify'
            : 'left',
    bullet,
    bulletColor: bulletColorOwner ? resolveColor(bulletColorOwner, options.ctx) : null,
    marginLeftPx: (Number(firstAttr(props, 'marL') ?? 0) || 0) / EMU_PER_PX,
    indentPx: (Number(firstAttr(props, 'indent') ?? 0) || 0) / EMU_PER_PX,
    fontSizePx: sizeSource.fontSizePx,
    lineHeight: BASE_LINE_HEIGHT * (lineSpacingPct != null ? lineSpacingPct / 100000 : 1),
    spaceBeforePx:
      spaceBeforePts != null ? (spaceBeforePts / 100) * PX_PER_PT * options.fontScale : 0
  }
}

// --- Shapes ------------------------------------------------------------------

function readStroke(
  spPr: Element | null,
  shape: Element,
  ctx: ColorContext
): PptxShapeStroke | null {
  const line = child(spPr, 'ln')
  if (line && child(line, 'noFill')) return null
  let color = readFill(line, ctx)
  if (color === undefined) color = styleRefColor(shape, 'lnRef', ctx)
  if (!color) return null

  const width = numberAttr(line, 'w')
  const dash = child(line, 'prstDash')?.getAttribute('val')
  const hasArrow = (name: string): boolean => {
    const type = child(line, name)?.getAttribute('type')
    return Boolean(type && type !== 'none')
  }
  return {
    color,
    widthPx: width != null ? Math.max(width / EMU_PER_PX, 0.75) : 1,
    dashed: Boolean(dash && dash !== 'solid'),
    headArrow: hasArrow('headEnd'),
    tailArrow: hasArrow('tailEnd')
  }
}

function buildShapeBlock(
  shape: Element,
  map: TransformMapper,
  groupFill: string | null,
  slide: SlideContext,
  dims: { slideWidth: number; slideHeight: number },
  id: string
): PptxSlideShapeBlock | null {
  const nonVisual = child(shape, 'nvSpPr') ?? child(shape, 'nvCxnSpPr')
  if (boolAttr(child(nonVisual, 'cNvPr'), 'hidden')) return null

  const ph = readPlaceholderKey(shape)
  const spPr = child(shape, 'spPr')
  const own = readRawTransform(spPr)
  const base = resolveTransform({ ph: ph ?? {}, xfrm: own }, ph ? slide.inheritanceChain : [])
  if (!base) return null
  const transform = map(base)
  const widthPx = transform.cx / EMU_PER_PX
  const heightPx = transform.cy / EMU_PER_PX

  const { ctx } = slide
  let fill = readFill(spPr, ctx, groupFill)
  if (fill === undefined) fill = styleRefColor(shape, 'fillRef', ctx)
  const stroke = readStroke(spPr, shape, ctx)

  const prstGeom = child(spPr, 'prstGeom')
  const prst = prstGeom?.getAttribute('prst') ?? (child(spPr, 'custGeom') ? null : 'rect')
  const geometry =
    prst && (fill || stroke)
      ? presetGeometry(prst, widthPx, heightPx, prstGeom ? readAdjustValues(prstGeom) : {})
      : null

  const txBody = child(shape, 'txBody')
  const chain = buildTextStyleChain(shape, ph, slide)
  const bodyAttr = (name: string): string | null => firstAttr(chain.bodyProps, name)
  const fontScaleRaw = numberAttr(child(child(txBody, 'bodyPr'), 'normAutofit'), 'fontScale')
  const options: ParagraphOptions = {
    chain,
    ctx,
    fontScale: fontScaleRaw != null ? fontScaleRaw / 100000 : 1
  }
  const numbering: NumberingState = { counters: [], types: [] }
  const paragraphs = txBody
    ? Array.from(txBody.children)
        .filter((node) => node.localName === 'p')
        .map((paragraph) => parseParagraph(paragraph, options, numbering))
    : []
  const text = paragraphs.map((p) => p.runs.map((run) => run.text).join('')).join('\n')
  const hasText = text.trim().length > 0

  if (!hasText && !geometry) return null

  const xfrm = child(spPr, 'xfrm')
  const anchor = bodyAttr('anchor')
  const inset = (name: string, fallback: number): number =>
    (Number(bodyAttr(name) ?? fallback) || 0) / EMU_PER_PX

  return {
    id,
    kind: 'shape',
    ...emuToPct(transform, dims.slideWidth, dims.slideHeight),
    rotationDeg: (numberAttr(xfrm, 'rot') ?? 0) / 60000,
    flipH: boolAttr(xfrm, 'flipH') ?? false,
    flipV: boolAttr(xfrm, 'flipV') ?? false,
    geometry,
    fill: fill ?? null,
    stroke,
    paragraphs: hasText ? paragraphs : [],
    anchor: anchor === 'ctr' ? 'middle' : anchor === 'b' ? 'bottom' : 'top',
    insetsPx: {
      left: inset('lIns', 91440),
      top: inset('tIns', 45720),
      right: inset('rIns', 91440),
      bottom: inset('bIns', 45720)
    },
    wrap: bodyAttr('wrap') !== 'none',
    text
  }
}

function readBackground(doc: Document | null, ctx: ColorContext): string | null | undefined {
  const background = doc ? getFirstElementByLocalName(doc, 'bg') : null
  if (!background) return undefined
  const backgroundProps = child(background, 'bgPr')
  if (backgroundProps) return readFill(backgroundProps, ctx) ?? null
  const backgroundRef = child(background, 'bgRef')
  return backgroundRef ? resolveColor(backgroundRef, ctx) : undefined
}

// --- Deck --------------------------------------------------------------------

export async function parsePptxDeck(bytes: ArrayBuffer): Promise<PptxDeckData> {
  const zip = await JSZip.loadAsync(toUint8Array(bytes))
  const presentationXml = await zip.file('ppt/presentation.xml')?.async('string')
  if (!presentationXml) {
    throw new Error('Missing presentation.xml')
  }

  const presentationDoc = parseXml(presentationXml)
  const slideSize = getFirstElementByLocalName(presentationDoc, 'sldSz')
  const slideWidth = numberAttr(slideSize, 'cx') ?? 0
  const slideHeight = numberAttr(slideSize, 'cy') ?? 0
  const dims = { slideWidth, slideHeight }

  const presentationRelsXml = await zip.file('ppt/_rels/presentation.xml.rels')?.async('string')
  const presentationRels = presentationRelsXml ? parseRelationships(presentationRelsXml) : {}
  const slideIds = getElementsByLocalName(presentationDoc, 'sldId')

  // Layouts, masters and themes are shared across slides; parse each once.
  const docCache = new Map<string, Promise<Document | null>>()
  const cachedXml = (path: string | null): Promise<Document | null> => {
    if (!path) return Promise.resolve(null)
    let pending = docCache.get(path)
    if (!pending) {
      pending = loadXml(zip, path)
      docCache.set(path, pending)
    }
    return pending
  }

  const slides: PptxSlideData[] = []

  for (let index = 0; index < slideIds.length; index += 1) {
    const slideRelationId = relationshipAttr(slideIds[index] ?? null, 'id')
    if (!slideRelationId) continue

    const relativeSlidePath = presentationRels[slideRelationId]
    if (!relativeSlidePath) continue

    const slidePath = resolveZipPath('ppt/presentation.xml', relativeSlidePath)
    const slideXml = await zip.file(slidePath)?.async('string')
    if (!slideXml) continue

    const slideDoc = parseXml(slideXml)
    const slideRelsPath = slidePath.replace(/([^/]+)$/, '_rels/$1.rels')
    const slideRelsXml = await zip.file(slideRelsPath)?.async('string')
    const slideRels = slideRelsXml ? parseRelationships(slideRelsXml) : {}

    const layoutPath = await relatedPartPath(zip, slidePath, '/slideLayout')
    const layoutDoc = await cachedXml(layoutPath)
    const masterPath = layoutPath ? await relatedPartPath(zip, layoutPath, '/slideMaster') : null
    const masterDoc = await cachedXml(masterPath)
    const themePath = masterPath ? await relatedPartPath(zip, masterPath, '/theme') : null
    const themeDoc = await cachedXml(themePath)

    const ctx: ColorContext = { theme: readTheme(themeDoc), colorMap: readColorMap(masterDoc) }
    const layoutPlaceholders = collectPlaceholders(layoutDoc)
    const masterPlaceholders = collectPlaceholders(masterDoc)
    const slideContext: SlideContext = {
      ctx,
      layoutPlaceholders,
      masterPlaceholders,
      masterTextStyles: masterDoc ? getFirstElementByLocalName(masterDoc, 'txStyles') : null,
      inheritanceChain: [layoutPlaceholders, masterPlaceholders]
    }

    const blocks: PptxSlideBlock[] = []
    const nextId = (kind: string): string => `${index}-${kind}-${blocks.length}`

    const addPicture = async (picture: Element, map: TransformMapper): Promise<void> => {
      const own = readRawTransform(child(picture, 'spPr'))
      const ph = readPlaceholderKey(picture)
      const base = resolveTransform(
        { ph: ph ?? {}, xfrm: own },
        ph ? slideContext.inheritanceChain : []
      )
      if (!base) return
      const embedId = relationshipAttr(getFirstElementByLocalName(picture, 'blip'), 'embed')
      const relativeImagePath = embedId ? slideRels[embedId] : null
      if (!relativeImagePath) return
      const imagePath = resolveZipPath(slidePath, relativeImagePath)
      const imageFile = zip.file(imagePath)
      if (!imageFile) return
      const imageBytes = await imageFile.async('arraybuffer')
      blocks.push({
        id: nextId('image'),
        kind: 'image',
        dataUrl: `data:${inferMimeFromPath(imagePath)};base64,${arrayBufferToBase64(imageBytes)}`,
        ...emuToPct(map(base), slideWidth, slideHeight)
      })
    }

    const addTable = (frame: Element, map: TransformMapper): void => {
      const table = getFirstElementByLocalName(frame, 'tbl')
      if (!table) return
      const rows = getElementsByLocalName(table, 'tr').map((row) =>
        getElementsByLocalName(row, 'tc').map((cell) => getTextFromDescendants(cell))
      )
      // graphicFrame carries its own xfrm directly (not under spPr).
      const own = readRawTransform(frame)
      if (!rows.length || !own) return
      blocks.push({
        id: nextId('table'),
        kind: 'table',
        rows,
        ...emuToPct(map(own), slideWidth, slideHeight)
      })
    }

    // Walk the shape tree in document order so z-order matches PowerPoint.
    const walk = async (
      container: Element,
      map: TransformMapper,
      groupFill: string | null
    ): Promise<void> => {
      for (const node of Array.from(container.children)) {
        switch (node.localName) {
          case 'sp':
          case 'cxnSp': {
            const block = buildShapeBlock(node, map, groupFill, slideContext, dims, nextId('shape'))
            if (block) blocks.push(block)
            break
          }
          case 'pic':
            await addPicture(node, map)
            break
          case 'graphicFrame':
            addTable(node, map)
            break
          case 'grpSp': {
            // Children with `a:grpFill` take this group's fill (nested groups inherit).
            const ownFill = readFill(child(node, 'grpSpPr'), ctx, groupFill)
            await walk(node, groupMapper(node, map), ownFill === undefined ? groupFill : ownFill)
            break
          }
          case 'AlternateContent': {
            // Prefer the fallback branch: it uses only core features we render.
            const branch = child(node, 'Fallback') ?? child(node, 'Choice')
            if (branch) await walk(branch, map, groupFill)
            break
          }
        }
      }
    }

    const shapeTree = getFirstElementByLocalName(slideDoc, 'spTree')
    if (shapeTree) await walk(shapeTree, (transform) => transform, null)

    const titleShape = getElementsByLocalName(slideDoc, 'sp').find((shape) => {
      const type = getFirstElementByLocalName(shape, 'ph')?.getAttribute('type')
      return type === 'title' || type === 'ctrTitle'
    })

    let background = readBackground(slideDoc, ctx)
    if (background === undefined) background = readBackground(layoutDoc, ctx)
    if (background === undefined) background = readBackground(masterDoc, ctx)

    slides.push({
      id: `${index + 1}`,
      title: titleShape ? getTextFromDescendants(titleShape) : `Slide ${index + 1}`,
      background: background ?? null,
      blocks
    })
  }

  return {
    width: Math.max(1, slideWidth / EMU_PER_PX),
    height: Math.max(1, slideHeight / EMU_PER_PX),
    slides
  }
}
