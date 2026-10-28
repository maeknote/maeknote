/**
 * Pure PPTX placeholder-inheritance model.
 *
 * In PresentationML a shape often omits its own position/size (`a:xfrm`) and
 * inherits it from the matching placeholder on the slide layout, which in turn
 * can inherit from the slide master. The previous renderer treated a missing
 * `xfrm` as position 0 / size 0, so inheriting shapes were drawn into a 0×0
 * box — the "slide read but blank" symptom. This module resolves the effective
 * transform by walking slide -> layout -> master placeholders, matching on
 * placeholder type and index the way PowerPoint does.
 *
 * The DOM traversal is done by the caller (which has the parsed XML); this
 * module is pure data so it can be unit-tested without a DOM.
 */

export interface Transform {
  x: number
  y: number
  cx: number
  cy: number
}

export interface PlaceholderKey {
  /** `ph@type`, e.g. 'title', 'body', 'ctrTitle'. Undefined = generic body. */
  type?: string
  /** `ph@idx`, the placeholder index. Undefined = 0. */
  idx?: string
}

export interface PlaceholderShape {
  ph: PlaceholderKey
  /** The shape's own transform, or null when it has no `a:xfrm`. */
  xfrm: Transform | null
}

/**
 * PowerPoint matches an inheriting shape to a layout/master placeholder first
 * by `idx`, then by `type`. A missing type on either side is treated as the
 * generic body placeholder, and a missing idx as "0". This mirrors the
 * matching order PowerPoint uses when resolving inherited geometry.
 */
export function placeholderMatches(a: PlaceholderKey, b: PlaceholderKey): boolean {
  const idxA = a.idx ?? '0'
  const idxB = b.idx ?? '0'
  if (idxA !== idxB) return false
  const typeA = normalizePlaceholderType(a.type)
  const typeB = normalizePlaceholderType(b.type)
  return typeA === typeB
}

/** 'ctrTitle' and 'title' both act as the title placeholder; '' = body. */
function normalizePlaceholderType(type?: string): string {
  if (!type) return 'body'
  if (type === 'ctrTitle') return 'title'
  if (type === 'subTitle') return 'body'
  return type
}

/**
 * Resolve the effective transform for a shape by inheritance.
 *
 * Returns the shape's own `xfrm` when present; otherwise the first matching
 * placeholder transform found walking the inheritance chain (layout, then
 * master). Returns null when nothing in the chain provides geometry — the
 * caller can then skip the shape rather than drawing it at 0×0.
 */
export function resolveTransform(
  shape: PlaceholderShape,
  inheritanceChain: PlaceholderShape[][]
): Transform | null {
  if (shape.xfrm) return shape.xfrm
  for (const level of inheritanceChain) {
    const match = level.find(
      (candidate) => candidate.xfrm && placeholderMatches(shape.ph, candidate.ph)
    )
    if (match?.xfrm) return match.xfrm
  }
  return null
}
