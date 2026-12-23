/** Waits until `read` returns something truthy, and returns it. */
export async function until(read, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = await read()
    if (value) return value
    if (Date.now() > deadline) throw new Error(`Still waiting after ${timeoutMs} ms: ${read}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}
