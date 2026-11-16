import type { FileDiskStat } from '../../shared/types'
import { open } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { parseXlsxPreview } from '../preview/xlsx/parseXlsxPreview'
import {
  XLSX_PREVIEW_LIMITS as LIMITS,
  type XlsxPreviewRequest,
  type XlsxPreviewResult,
  type XlsxWorkerResponse
} from '../../shared/xlsxPreview'

type ParentPort = {
  on: (event: 'message', callback: (event: { data: XlsxPreviewRequest }) => void) => void
  postMessage: (value: XlsxWorkerResponse) => void
}
const port = (process as NodeJS.Process & { parentPort?: ParentPort }).parentPort
if (!port) throw new Error('XLSX preview worker requires a parent port.')
let started = false
port.on('message', async ({ data: request }) => {
  if (started) return
  started = true
  let result: XlsxPreviewResult
  try {
    const handle = await open(request.filePath, 'r')
    let diskStat: FileDiskStat
    let bytes: Buffer
    try {
      const stat = await handle.stat()
      if (!stat.isFile() || stat.size > LIMITS.sourceBytes)
        throw new Error('Spreadsheet exceeds the source byte limit.')
      const buffer = Buffer.alloc(Math.min(stat.size + 1, LIMITS.sourceBytes + 1))
      let used = 0
      while (used < buffer.length) {
        const read = await handle.read(buffer, used, buffer.length - used, used)
        if (!read.bytesRead) break
        used += read.bytesRead
      }
      const after = await handle.stat()
      if (
        used !== stat.size ||
        after.size !== stat.size ||
        after.mtimeMs !== stat.mtimeMs ||
        after.ctimeMs !== stat.ctimeMs
      )
        throw new Error('Spreadsheet changed while being read. Reopen the preview.')
      diskStat = { mtimeMs: Math.floor(after.mtimeMs), size: after.size }
      bytes = buffer.subarray(0, used)
    } finally {
      await handle.close()
    }
    const sourceVersion = createHash('sha256').update(bytes).digest('hex')
    if (request.sourceVersion && request.sourceVersion !== sourceVersion) {
      result = {
        success: false,
        code: 'changed',
        error: 'Spreadsheet changed. Reopen the preview to load the latest version.'
      }
    } else {
      result = { success: true, diskStat, sourceVersion, ...parseXlsxPreview(bytes, request.sheet) }
    }
  } catch (error) {
    result = {
      success: false,
      code: 'failed',
      error: error instanceof Error ? error.message : 'Failed to read spreadsheet.'
    }
  }
  port.postMessage({ requestId: request.requestId, result })
})
