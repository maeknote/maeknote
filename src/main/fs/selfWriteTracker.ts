import { readFile } from 'node:fs/promises'
import { hashBytes } from './safeWrite'

/** Suppress only bytes written by this window, never a later external edit. */
export class SelfWriteTracker {
  private readonly marks = new Map<
    string,
    { writerId: number; hash: string; timer: ReturnType<typeof setTimeout> }
  >()

  mark(filePath: string, writerId: number, content: string): void {
    const previous = this.marks.get(filePath)
    if (previous) clearTimeout(previous.timer)
    const timer = setTimeout(() => this.marks.delete(filePath), 2000)
    timer.unref()
    this.marks.set(filePath, { writerId, hash: hashBytes(Buffer.from(content)), timer })
  }

  async matches(filePath: string, windowId: number): Promise<boolean> {
    const mark = this.marks.get(filePath)
    if (mark?.writerId !== windowId) return false
    try {
      return hashBytes(await readFile(filePath)) === mark.hash
    } catch {
      return false
    }
  }
}
