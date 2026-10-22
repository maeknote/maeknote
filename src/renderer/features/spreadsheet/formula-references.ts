interface Reference {
  column: number
  row: number
  absoluteColumn: string
  absoluteRow: string
}
function columnNumber(label: string): number {
  let value = 0
  for (const char of label) value = value * 26 + char.charCodeAt(0) - 64
  return value
}
function columnLabel(value: number): string {
  let label = ''
  while (value > 0) {
    value--
    label = String.fromCharCode(65 + (value % 26)) + label
    value = Math.floor(value / 26)
  }
  return label
}
function parseReference(text: string): Reference {
  const match = /^(\$?)([A-Z]+)(\$?)(\d+)$/i.exec(text)!
  return {
    column: columnNumber(match[2].toUpperCase()),
    row: Number(match[4]),
    absoluteColumn: match[1],
    absoluteRow: match[3]
  }
}
function formatReference(value: Reference | null): string {
  if (!value || value.column < 1 || value.column > 16384 || value.row < 1 || value.row > 1048576)
    return '#REF!'
  return `${value.absoluteColumn}${columnLabel(value.column)}${value.absoluteRow}${value.row}`
}
function transformReferences(
  formula: string,
  transform: (reference: Reference) => Reference | null,
  rangeTransform?: (start: Reference, end: Reference) => [Reference, Reference] | null
): string {
  if (!formula.startsWith('=')) return formula
  return formula.replace(
    /"(?:[^"]|"")*"|\$?[A-Z]{1,3}\$?[1-9]\d*(?::\$?[A-Z]{1,3}\$?[1-9]\d*)?/gi,
    (token: string, offset: number) => {
      if (
        token.startsWith('"') ||
        /[A-Z0-9_.!]/i.test(formula[offset - 1] ?? '') ||
        /[A-Z0-9_(]/i.test(formula[offset + token.length] ?? '')
      )
        return token
      const parts = token.split(':').map(parseReference)
      if (parts.length === 1) return formatReference(transform(parts[0]))
      const range = rangeTransform
        ? rangeTransform(parts[0], parts[1])
        : [transform(parts[0]), transform(parts[1])]
      if (!range || !range[0] || !range[1]) return '#REF!'
      return `${formatReference(range[0])}:${formatReference(range[1])}`
    }
  )
}
export function adjustFormulaReferences(
  formula: string,
  rowOffset: number,
  columnOffset: number
): string {
  return transformReferences(formula, (ref) => ({
    ...ref,
    row: ref.row + (ref.absoluteRow ? 0 : rowOffset),
    column: ref.column + (ref.absoluteColumn ? 0 : columnOffset)
  }))
}
export function shiftFormulaReferences(
  formula: string,
  axis: 'row' | 'column',
  boundary: number,
  delta: -1 | 1
): string {
  const transform = (ref: Reference): Reference | null => {
    const current = ref[axis]
    if (delta === -1 && current === boundary) return null
    return {
      ...ref,
      [axis]: current + (delta === 1 ? (current >= boundary ? 1 : 0) : current > boundary ? -1 : 0)
    }
  }
  return transformReferences(formula, transform, (start, end) => {
    if (delta === 1) return [transform(start)!, transform(end)!]
    const low = Math.min(start[axis], end[axis]),
      high = Math.max(start[axis], end[axis])
    if (low === high && low === boundary) return null
    const endpoint = (ref: Reference, other: Reference): Reference =>
      ref[axis] === boundary
        ? { ...ref, [axis]: other[axis] > ref[axis] ? boundary : boundary - 1 }
        : transform(ref)!
    return [endpoint(start, end), endpoint(end, start)]
  })
}
/** Rebind ranges only when the original referenced rows remain one rectangle. */
export function remapFormulaRows(
  formula: string,
  oldToNew: Map<number, number>,
  originalRowCount = oldToNew.size,
  budget = { remaining: 2_000_000 }
): string {
  const transform = (ref: Reference): Reference | null => {
    const row = oldToNew.get(ref.row - 1)
    // References into virtual blank rows keep their coordinate.
    if (row === undefined && ref.row > originalRowCount)
      return { ...ref, row: ref.row + oldToNew.size - originalRowCount }
    return row === undefined ? null : { ...ref, row: row + 1 }
  }
  return transformReferences(formula, transform, (start, end) => {
    budget.remaining -= Math.abs(end.row - start.row) + 1
    if (budget.remaining < 0)
      throw new Error(
        'Reference transformation exceeds the command work limit. The sheet was not changed.'
      )
    const rows: number[] = []
    if (Math.abs(end.row - start.row) > 50000)
      throw new Error('Formula range exceeds editing limits')
    for (let row = Math.min(start.row, end.row); row <= Math.max(start.row, end.row); row++) {
      const mapped = oldToNew.get(row - 1)
      if (mapped !== undefined) rows.push(mapped + 1)
      else if (row > originalRowCount) rows.push(row + oldToNew.size - originalRowCount)
    }
    if (!rows.length) return null
    rows.sort((a, b) => a - b)
    if (rows.at(-1)! - rows[0] + 1 !== rows.length)
      throw new Error('This operation would split a formula range. The sheet was not changed.')
    return [
      { ...start, row: rows[0] },
      { ...end, row: rows.at(-1)! }
    ]
  })
}

/** Move references with cut cells, including absolute references and dependent formulas. */
export function moveFormulaReferences(
  formula: string,
  destinations: Map<string, { row: number; column: number }>,
  budget = { remaining: 2_000_000 }
): string {
  const transform = (ref: Reference): Reference => {
    const target = destinations.get(`${ref.row - 1}:${ref.column - 1}`)
    return target ? { ...ref, row: target.row + 1, column: target.column + 1 } : ref
  }
  return transformReferences(formula, transform, (start, end) => {
    budget.remaining -=
      (Math.abs(end.row - start.row) + 1) * (Math.abs(end.column - start.column) + 1)
    if (budget.remaining < 0)
      throw new Error(
        'Reference transformation exceeds the command work limit. The sheet was not changed.'
      )
    const mapped: Reference[] = []
    for (let row = Math.min(start.row, end.row); row <= Math.max(start.row, end.row); row++)
      for (
        let column = Math.min(start.column, end.column);
        column <= Math.max(start.column, end.column);
        column++
      ) {
        if (mapped.length >= 500000) throw new Error('Formula range exceeds editing limits')
        mapped.push(transform({ ...start, row, column }))
      }
    const rows = mapped.map((ref) => ref.row),
      columns = mapped.map((ref) => ref.column)
    const minRow = rows.reduce((a, b) => Math.min(a, b)),
      maxRow = rows.reduce((a, b) => Math.max(a, b))
    const minColumn = columns.reduce((a, b) => Math.min(a, b)),
      maxColumn = columns.reduce((a, b) => Math.max(a, b))
    const unique = new Set(mapped.map((ref) => `${ref.row}:${ref.column}`))
    if ((maxRow - minRow + 1) * (maxColumn - minColumn + 1) !== unique.size)
      throw new Error('This move would split a formula range. The sheet was not changed.')
    return [
      { ...start, row: minRow, column: minColumn },
      { ...end, row: maxRow, column: maxColumn }
    ]
  })
}
