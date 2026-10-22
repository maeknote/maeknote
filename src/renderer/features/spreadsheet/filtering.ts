export interface ColumnFilter {
  mode: 'contains' | 'value'
  text: string
  values?: string[]
}
export function isFilterActive(filter: ColumnFilter): boolean {
  return filter.text !== '' || (filter.mode === 'value' && filter.values !== undefined)
}
export function matchesFilter(value: string, filter: ColumnFilter): boolean {
  if (!isFilterActive(filter)) return true
  if (filter.mode === 'value')
    return filter.values ? filter.values.includes(value) : value === filter.text
  return value.toLocaleLowerCase().includes(filter.text.toLocaleLowerCase())
}
export function filterRows(
  rowCount: number,
  filters: Record<number, ColumnFilter>,
  header: boolean,
  getValue: (row: number, column: number) => string
): number[] {
  const active = Object.entries(filters).filter(([, filter]) => isFilterActive(filter))
  const rows: number[] = []
  for (let row = 0; row < rowCount; row++)
    if (
      (header && row === 0) ||
      active.every(([column, filter]) => matchesFilter(getValue(row, Number(column)), filter))
    )
      rows.push(row)
  return rows
}
