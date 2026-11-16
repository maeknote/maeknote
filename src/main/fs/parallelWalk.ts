/** Directories one walk reads or resolves at the same time. */
export const SCAN_CONCURRENCY = 8

/**
 * Runs `fn` over `items` with at most `limit` calls in flight. Results keep
 * the order of `items`, so a walk built on it stays deterministic.
 */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++
      results[index] = await fn(items[index], index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}
