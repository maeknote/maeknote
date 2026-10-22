// Stand-in for `@renderer/features/spreadsheet` in the save pipeline test.
// The real module pulls in the React grid; the pipeline only needs the CSV
// draft hooks, and tests set `csvStub.flushResult` to simulate a failed save.

export const csvStub = { flushResult: true, flushed: [] as Array<string | undefined> }

export function SpreadsheetEditor(): null {
  return null
}
export function hasCsvSession(): boolean {
  return false
}
export function isCsvDirty(): boolean {
  return false
}
export async function flushCsv(prefix?: string): Promise<boolean> {
  csvStub.flushed.push(prefix)
  return csvStub.flushResult
}
export async function closeCsv(): Promise<boolean> {
  return true
}
export function rebaseCsv(): void {}
