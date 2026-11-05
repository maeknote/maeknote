import type { IpcRegistrar } from '../security/ipc'
import { revalidateMutation, revalidateRequest } from '../security/ipc'
import { realpath } from 'fs/promises'
import { extname } from 'path'
import { SafeWriteError, writeFileSafely } from '../fs/safeWrite'
import { decodeCsv } from '../../shared/csvCodec'
import { CSV_EDIT_LIMITS } from '../../shared/csv'
import type { CsvWriteRequest, CsvWriteResult } from '../../shared/types'
import { IPC_CHANNELS } from '../../shared/constants'

export function registerCsvHandlers(ipc: IpcRegistrar): void {
  const queues = new Map<string, Promise<CsvWriteResult>>()
  ipc.handle(
    IPC_CHANNELS.CSV_WRITE,
    async (event, request: CsvWriteRequest): Promise<CsvWriteResult> => {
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
          try {
            await revalidateRequest(event)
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
            // Same atomic, conflict-checked write as notes (hash checked before
            // and again right before the rename).
            const written = await writeFileSafely(targetPath, request.content, {
              base: { hash: request.expectedHash },
              authorize: () => revalidateMutation(event)
            })
            return { success: true, hash: written.hash }
          } catch (error) {
            if (error instanceof SafeWriteError && error.code === 'CONFLICT_CHANGED')
              return {
                success: false,
                error: 'The CSV changed on disk. Reload the file before saving.',
                conflict: true
              }
            if (error instanceof SafeWriteError && error.code === 'CONFLICT_DELETED')
              return {
                success: false,
                error: 'The CSV no longer exists. Your draft is preserved.',
                conflict: true
              }
            return {
              success: false,
              error: error instanceof Error ? error.message : 'Failed to save CSV'
            }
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
