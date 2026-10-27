/**
 * Limits concurrent page renders. A waiting request is dropped when its signal
 * aborts, so pages scrolled past before their turn never start.
 */
export class RenderQueue {
  private active = 0
  private waiting: Array<{ signal: AbortSignal; grant: (release: () => void) => void }> = []

  constructor(private readonly limit: number) {}

  acquire(signal: AbortSignal): Promise<() => void> {
    return new Promise((resolve, reject) => {
      const entry = { signal, grant: resolve }
      this.waiting.push(entry)
      signal.addEventListener(
        'abort',
        () => {
          const index = this.waiting.indexOf(entry)
          if (index !== -1) this.waiting.splice(index, 1)
          reject(new DOMException('Render request aborted', 'AbortError'))
        },
        { once: true }
      )
      this.pump()
    })
  }

  private pump(): void {
    while (this.active < this.limit && this.waiting.length > 0) {
      const entry = this.waiting.shift()!
      if (entry.signal.aborted) continue
      this.active += 1
      let released = false
      entry.grant(() => {
        if (released) return
        released = true
        this.active -= 1
        this.pump()
      })
    }
  }
}
