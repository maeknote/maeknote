/**
 * Pure DrawingML color math.
 *
 * Most real decks reference theme colors (`a:schemeClr`) and adjust them with
 * child modifiers such as `lumMod`/`lumOff` ("Accent 1, darker 25%"). The DOM
 * lookup lives in the parser; this module only applies the modifiers so it can
 * be unit-tested without a DOM.
 */

export interface ColorModifier {
  /** Modifier element local name, e.g. 'lumMod', 'tint', 'alpha'. */
  name: string
  /** Modifier value as a fraction (`val / 100000`). */
  value: number
}

interface Rgb {
  r: number
  g: number
  b: number
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function parseHex(hex: string): Rgb | null {
  const clean = hex.replace(/^#/, '')
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16)
  }
}

function rgbToHsl({ r, g, b }: Rgb): { h: number; s: number; l: number } {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0)
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  return { h: h / 6, s, l }
}

function hslToRgb({ h, s, l }: { h: number; s: number; l: number }): Rgb {
  if (s === 0) {
    const v = l * 255
    return { r: v, g: v, b: v }
  }
  const hue = (p: number, q: number, t: number): number => {
    let tt = t
    if (tt < 0) tt += 1
    if (tt > 1) tt -= 1
    if (tt < 1 / 6) return p + (q - p) * 6 * tt
    if (tt < 1 / 2) return q
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6
    return p
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  // Keep channels fractional; chained modifiers round once at the end.
  return {
    r: hue(p, q, h + 1 / 3) * 255,
    g: hue(p, q, h) * 255,
    b: hue(p, q, h - 1 / 3) * 255
  }
}

function toHex({ r, g, b }: Rgb): string {
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase()
}

/**
 * Apply DrawingML color modifiers in document order to a 6-digit hex color.
 * Returns `#RRGGBB`, or `rgba(...)` when an alpha modifier is present.
 * Unknown modifiers are ignored.
 */
export function applyColorModifiers(hex: string, modifiers: ColorModifier[]): string | null {
  let rgb = parseHex(hex)
  if (!rgb) return null
  let alpha = 1

  for (const { name, value } of modifiers) {
    switch (name) {
      case 'lumMod': {
        const hsl = rgbToHsl(rgb)
        rgb = hslToRgb({ ...hsl, l: clamp01(hsl.l * value) })
        break
      }
      case 'lumOff': {
        const hsl = rgbToHsl(rgb)
        rgb = hslToRgb({ ...hsl, l: clamp01(hsl.l + value) })
        break
      }
      case 'satMod': {
        const hsl = rgbToHsl(rgb)
        rgb = hslToRgb({ ...hsl, s: clamp01(hsl.s * value) })
        break
      }
      case 'tint': {
        // tint keeps `value` of the color and blends the rest toward white.
        const current: Rgb = rgb
        const blend = (c: number): number => c * value + 255 * (1 - value)
        rgb = { r: blend(current.r), g: blend(current.g), b: blend(current.b) }
        break
      }
      case 'shade': {
        const current: Rgb = rgb
        rgb = { r: current.r * value, g: current.g * value, b: current.b * value }
        break
      }
      case 'alpha':
        alpha = clamp01(value)
        break
      default:
        break
    }
  }

  if (alpha < 1) {
    return `rgba(${Math.round(rgb.r)}, ${Math.round(rgb.g)}, ${Math.round(rgb.b)}, ${Number(alpha.toFixed(3))})`
  }
  return toHex(rgb)
}
