/** Preserve keyboard position without selecting or opening a file. */
export function pickNextFocus(
  previous: readonly string[],
  next: ReadonlySet<string>,
  removed: string
): string | null {
  const index = previous.indexOf(removed)
  if (index >= 0) {
    for (let i = index + 1; i < previous.length; i++) if (next.has(previous[i])) return previous[i]
    for (let i = index - 1; i >= 0; i--) if (next.has(previous[i])) return previous[i]
  }
  let parent = removed
  while (parent.includes('/')) {
    parent = parent.slice(0, parent.lastIndexOf('/'))
    if (next.has(parent)) return parent
  }
  return null
}
