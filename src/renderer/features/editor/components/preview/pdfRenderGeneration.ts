/**
 * Monotonic render-generation guard for a single PDF page.
 *
 * Each render attempt (new document, page, or scale) takes the next generation
 * number. An async task compares the generation it started with against the
 * latest before it commits its canvas/text layer or an error. A task whose
 * generation is stale must not paint, must not clear a newer canvas, and must
 * not overwrite a newer error — this is what prevents the "blank page after
 * zoom" race where a cancelled low-scale render lands after the new one.
 */
export class RenderGeneration {
  private current = 0

  /** Begin a new attempt and return its generation token. */
  next(): number {
    this.current += 1
    return this.current
  }

  /** The generation of the most recent attempt. */
  get latest(): number {
    return this.current
  }

  /** True when `generation` is still the most recent attempt. */
  isCurrent(generation: number): boolean {
    return generation === this.current
  }
}
