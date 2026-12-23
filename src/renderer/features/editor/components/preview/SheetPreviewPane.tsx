import { SpreadsheetEditor } from '@renderer/features/spreadsheet/SpreadsheetEditor'
import type { PreviewFormatProps } from './types'

/**
 * CSV opens in the editable spreadsheet. Other sheet formats use the read-only
 * XlsxPreviewPane, which PreviewPane loads on demand with SheetJS.
 */
export function SheetPreviewPane(props: PreviewFormatProps) {
  return <SpreadsheetEditor {...props} />
}
