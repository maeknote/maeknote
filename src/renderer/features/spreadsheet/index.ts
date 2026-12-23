// No React component here: the tab store and the save code import this file, and the grid imports the
// tab store. The editor itself is `./SpreadsheetEditor`.
export { hasCsvSession, isCsvBusy, isCsvDirty, flushCsv, closeCsv, rebaseCsv } from './session'

/**
 * Pure coordinate/range math, shared with read-only grid viewers (e.g. the
 * XLSX preview).
 */
export {
  normalizeRange,
  singleSelection,
  selectionContains,
  type CellPosition,
  type SelectionModel
} from './selection'

/** A1-style column label for a zero-based column index. */
export { columnLabel } from './model'
