import type { IpcMain } from 'electron'
import { createHash, randomUUID } from 'crypto'
import { readFile, writeFile, rename, unlink, stat, realpath } from 'fs/promises'
import { basename, dirname, extname, join } from 'path'
import { decodeCsv } from '../../shared/csvCodec'
import { CSV_EDIT_LIMITS } from '../../shared/csv'
import type { CsvWriteRequest, CsvWriteResult } from '../../shared/types'
import { IPC_CHANNELS } from '../../shared/constants'

const hash = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
export function registerCsvHandlers(ipc: IpcMain): void {
  const queues = new Map<string, Promise<CsvWriteResult>>()
  ipc.handle(
    IPC_CHANNELS.CSV_WRITE,
    async (_, request: CsvWriteRequest): Promise<CsvWriteResult> => {
      if (!request || typeof request.filePath !== 'string')
        return { success: false, error: 'Invalid CSV save request' }
      let targetPath: string
      try {
        targetPath = await realpath(request.filePath)
      } catch {
        return {
          success: false,
          error: 'The CSV no longer exists. Your draft is preserved.',
          conflict: true
        }
      }
      const pending = (queues.get(targetPath) ?? Promise.resolve()).then(
        async (): Promise<CsvWriteResult> => {
          let temporary: string | undefined
          try {
            if (
              typeof request.filePath !== 'string' ||
              extname(request.filePath).toLowerCase() !== '.csv' ||
              typeof request.content !== 'string' ||
              !/^[a-f0-9]{64}$/.test(request.expectedHash)
            )
              throw new Error('Invalid CSV save request')
            if (Buffer.byteLength(request.content) > CSV_EDIT_LIMITS.bytes)
              throw new Error('CSV files must be 5 MiB or smaller')
            const validation = decodeCsv(request.content)
            if (validation.readonlyReason) throw new Error(validation.readonlyReason)
            const current = await readFile(targetPath)
            if (hash(current) !== request.expectedHash)
              return {
                success: false,
                error: 'The CSV changed on disk. Reload the file before saving.',
                conflict: true
              }
            const info = await stat(targetPath)
            temporary = join(
              dirname(targetPath),
              `.${basename(request.filePath)}.${randomUUID()}.maek-tmp`
            )
            await writeFile(temporary, request.content, {
              encoding: 'utf8',
              flag: 'wx',
              mode: info.mode
            })
            if (hash(await readFile(targetPath)) !== request.expectedHash)
              return {
                success: false,
                error: 'The CSV changed during save. Your draft is preserved.',
                conflict: true
              }
            await rename(temporary, targetPath)
            return { success: true, hash: hash(Buffer.from(request.content)) }
          } catch (error) {
            return {
              success: false,
              error: error instanceof Error ? error.message : 'Failed to save CSV'
            }
          } finally {
            if (temporary) await unlink(temporary).catch(() => undefined)
          }
        }
      )
      queues.set(targetPath, pending)
      void pending.finally(() => {
        if (queues.get(targetPath) === pending) queues.delete(targetPath)
      })
      return pending
    }
  )
}
