/**
 * Pure helpers for PPTX shapes and paragraph bullets.
 *
 * Preset geometry (`a:prstGeom`) is drawn as an SVG path in the shape's own
 * pixel box. Only the common presets are modelled; unknown presets fall back
 * to a rectangle so a filled or outlined box still shows where it sits.
 */

export interface ShapePath {
  /** SVG path data in shape-local pixels (origin at the top-left corner). */
  d: string
  /** False for open strokes (lines and connectors). */
  closed: boolean
}

/** Preset adjust values from `a:avLst/a:gd`, keyed by name, as raw OOXML numbers. */
export type AdjustValues = Record<string, number>

const LINE_PRESETS = new Set(['line', 'straightConnector1'])

function fmt(value: number): string {
  return Number(value.toFixed(2)).toString()
}

function polygon(points: Array<[number, number]>): string {
  return points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${fmt(x)} ${fmt(y)}`).join(' ') + ' Z'
}

function adj(values: AdjustValues, name: string, fallback: number): number {
  return (values[name] ?? fallback) / 100000
}

/**
 * Build the path for a preset geometry, or null when the box has no area and
 * the preset is not a line.
 */
export function presetGeometry(
  prst: string,
  w: number,
  h: number,
  values: AdjustValues = {}
): ShapePath | null {
  if (LINE_PRESETS.has(prst)) {
    return { d: `M0 0 L${fmt(w)} ${fmt(h)}`, closed: false }
  }
  if (prst.startsWith('bentConnector')) {
    const d =
      prst === 'bentConnector2'
        ? `M0 0 L${fmt(w)} 0 L${fmt(w)} ${fmt(h)}`
        : `M0 0 L${fmt(w / 2)} 0 L${fmt(w / 2)} ${fmt(h)} L${fmt(w)} ${fmt(h)}`
    return { d, closed: false }
  }
  if (prst.startsWith('curvedConnector')) {
    return {
      d: `M0 0 C${fmt(w / 2)} 0 ${fmt(w / 2)} ${fmt(h)} ${fmt(w)} ${fmt(h)}`,
      closed: false
    }
  }
  if (w <= 0 || h <= 0) return null

  const ss = Math.min(w, h)

  switch (prst) {
    case 'ellipse': {
      const rx = w / 2
      const ry = h / 2
      return {
        d: `M0 ${fmt(ry)} A${fmt(rx)} ${fmt(ry)} 0 1 0 ${fmt(w)} ${fmt(ry)} A${fmt(rx)} ${fmt(ry)} 0 1 0 0 ${fmt(ry)} Z`,
        closed: true
      }
    }
    case 'roundRect': {
      const r = Math.min(ss * adj(values, 'adj', 16667), ss / 2)
      return {
        d:
          `M${fmt(r)} 0 L${fmt(w - r)} 0 A${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(w)} ${fmt(r)} ` +
          `L${fmt(w)} ${fmt(h - r)} A${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(w - r)} ${fmt(h)} ` +
          `L${fmt(r)} ${fmt(h)} A${fmt(r)} ${fmt(r)} 0 0 1 0 ${fmt(h - r)} ` +
          `L0 ${fmt(r)} A${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(r)} 0 Z`,
        closed: true
      }
    }
    case 'triangle': {
      const apex = w * adj(values, 'adj', 50000)
      return {
        d: polygon([
          [apex, 0],
          [w, h],
          [0, h]
        ]),
        closed: true
      }
    }
    case 'rtTriangle':
      return {
        d: polygon([
          [0, 0],
          [w, h],
          [0, h]
        ]),
        closed: true
      }
    case 'diamond':
      return {
        d: polygon([
          [w / 2, 0],
          [w, h / 2],
          [w / 2, h],
          [0, h / 2]
        ]),
        closed: true
      }
    case 'homePlate': {
      const x = w - ss * adj(values, 'adj', 50000)
      return {
        d: polygon([
          [0, 0],
          [x, 0],
          [w, h / 2],
          [x, h],
          [0, h]
        ]),
        closed: true
      }
    }
    case 'chevron': {
      const x = ss * adj(values, 'adj', 50000)
      return {
        d: polygon([
          [0, 0],
          [w - x, 0],
          [w, h / 2],
          [w - x, h],
          [0, h],
          [x, h / 2]
        ]),
        closed: true
      }
    }
    case 'rightArrow':
    case 'leftArrow': {
      const half = (h * adj(values, 'adj1', 50000)) / 2
      const head = ss * adj(values, 'adj2', 50000)
      const y1 = h / 2 - half
      const y2 = h / 2 + half
      const points: Array<[number, number]> =
        prst === 'rightArrow'
          ? [
              [0, y1],
              [w - head, y1],
              [w - head, 0],
              [w, h / 2],
              [w - head, h],
              [w - head, y2],
              [0, y2]
            ]
          : [
              [w, y1],
              [head, y1],
              [head, 0],
              [0, h / 2],
              [head, h],
              [head, y2],
              [w, y2]
            ]
      return { d: polygon(points), closed: true }
    }
    case 'upArrow':
    case 'downArrow': {
      const half = (w * adj(values, 'adj1', 50000)) / 2
      const head = ss * adj(values, 'adj2', 50000)
      const x1 = w / 2 - half
      const x2 = w / 2 + half
      const points: Array<[number, number]> =
        prst === 'downArrow'
          ? [
              [x1, 0],
              [x1, h - head],
              [0, h - head],
              [w / 2, h],
              [w, h - head],
              [x2, h - head],
              [x2, 0]
            ]
          : [
              [x1, h],
              [x1, head],
              [0, head],
              [w / 2, 0],
              [w, head],
              [x2, head],
              [x2, h]
            ]
      return { d: polygon(points), closed: true }
    }
    default:
      // 'rect' and every preset not modelled above.
      return {
        d: polygon([
          [0, 0],
          [w, 0],
          [w, h],
          [0, h]
        ]),
        closed: true
      }
  }
}

// --- Bullets -----------------------------------------------------------------

const SYMBOL_FONT_BULLETS: Record<string, string> = {
  '§': '▪',
  Ø: '➢',
  ü: '✓',
  q: '❑',
  n: '■',
  l: '●',
  Ü: '➤',
  v: '❖',
  w: '⬥',
  Ÿ: '•',
  à: '➔',
  è: '➔',
  '·': '•'
}

/**
 * Map a bullet character to a glyph the browser can draw. Wingdings/Symbol
 * bullets are stored as Latin characters (or Private Use Area codes) that only
 * mean something in those fonts.
 */
export function normalizeBulletChar(char: string, typeface: string | null): string {
  if (!char) return '•'
  let value = char
  const code = value.codePointAt(0) ?? 0
  // Symbol fonts are often written into the U+F000–U+F0FF Private Use Area.
  if (code >= 0xf000 && code <= 0xf0ff) value = String.fromCodePoint(code - 0xf000)
  const font = (typeface ?? '').toLowerCase()
  const isSymbolFont = font.includes('wingdings') || font === 'symbol' || value !== char
  if (isSymbolFont) return SYMBOL_FONT_BULLETS[value] ?? '•'
  return value
}

function toRoman(value: number): string {
  const table: Array<[number, string]> = [
    [1000, 'm'],
    [900, 'cm'],
    [500, 'd'],
    [400, 'cd'],
    [100, 'c'],
    [90, 'xc'],
    [50, 'l'],
    [40, 'xl'],
    [10, 'x'],
    [9, 'ix'],
    [5, 'v'],
    [4, 'iv'],
    [1, 'i']
  ]
  let rest = value
  let out = ''
  for (const [n, s] of table) {
    while (rest >= n) {
      out += s
      rest -= n
    }
  }
  return out
}

function toAlpha(value: number): string {
  let rest = value
  let out = ''
  while (rest > 0) {
    rest -= 1
    out = String.fromCharCode(97 + (rest % 26)) + out
    rest = Math.floor(rest / 26)
  }
  return out
}

/** Label for the `n`-th (1-based) paragraph of an `a:buAutoNum` list. */
export function autoNumberLabel(type: string, n: number): string {
  const match =
    /^(arabic|alphaLc|alphaUc|romanLc|romanUc)(Period|ParenR|ParenBoth|Plain|Minus)?/.exec(type)
  const scheme = match?.[1] ?? 'arabic'
  const suffix = match?.[2] ?? 'Period'

  let body: string
  if (scheme === 'alphaLc') body = toAlpha(n)
  else if (scheme === 'alphaUc') body = toAlpha(n).toUpperCase()
  else if (scheme === 'romanLc') body = toRoman(n)
  else if (scheme === 'romanUc') body = toRoman(n).toUpperCase()
  else body = String(n)

  if (suffix === 'ParenR') return `${body})`
  if (suffix === 'ParenBoth') return `(${body})`
  if (suffix === 'Plain') return body
  if (suffix === 'Minus') return `- ${body} -`
  return `${body}.`
}
