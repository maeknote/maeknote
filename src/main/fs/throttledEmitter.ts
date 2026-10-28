import type { FileChange } from '../../shared/types'

interface Options {
  emit: (changes: FileChange[]) => void
  onOverflow: () => void
  onBusy?: (busy: boolean) => void
  chunkSize?: number
  delayMs?: number
  capacity?: number
  busyThreshold?: number
  schedule?: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>
  cancel?: (timer: ReturnType<typeof setTimeout>) => void
}

/** Bounded watcher queue. App operations use the service's immediate emit path. */
export class ThrottledEmitter {
  private pending: FileChange[] = []
  private timer: ReturnType<typeof setTimeout> | null = null
  private busy = false
  private overflowed = false
  constructor(private options: Options) {}

  push(changes: FileChange[]): void {
    if (this.overflowed) return
    if (this.pending.length + changes.length > (this.options.capacity ?? 30_000)) {
      this.clear()
      this.overflowed = true
      this.options.onOverflow()
      return
    }
    this.pending.push(...changes)
    if (this.pending.length > (this.options.busyThreshold ?? 2000)) this.setBusy(true)
    if (!this.timer) this.drain()
  }

  /** Earlier watcher echoes must not resurrect an item an immediate operation just changed. */
  discardPaths(paths: string[]): void {
    this.pending = this.pending.filter((change) => {
      const candidate = change.path ?? change.node?.id
      return (
        !candidate || !paths.some((path) => candidate === path || candidate.startsWith(`${path}/`))
      )
    })
  }

  /** Resume only after the overflow recovery snapshot has been requested. */
  resume(): void {
    this.overflowed = false
  }

  private drain = (): void => {
    this.timer = null
    const chunk = this.pending.splice(0, this.options.chunkSize ?? 500)
    if (chunk.length) {
      this.options.emit(chunk)
      // Retain the rest delay even when the queue just became empty.
      this.timer = (this.options.schedule ?? setTimeout)(this.drain, this.options.delayMs ?? 200)
      this.timer.unref?.()
    } else this.setBusy(false)
  }

  private setBusy(value: boolean): void {
    if (this.busy === value) return
    this.busy = value
    this.options.onBusy?.(value)
  }

  clear(): void {
    if (this.timer) (this.options.cancel ?? clearTimeout)(this.timer)
    this.timer = null
    this.pending = []
    this.setBusy(false)
  }
}
