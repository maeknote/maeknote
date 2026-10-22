/** Keep IPC mutations and watcher reconciliation in the same workspace order. */
const queues = new Map<string, Promise<unknown>>()
export function runDatabaseOperation<T>(
  workspace: string,
  operation: () => Promise<T> | T
): Promise<T> {
  const pending = (queues.get(workspace) ?? Promise.resolve())
    .catch(() => undefined)
    .then(operation)
  queues.set(workspace, pending)
  void pending
    .finally(() => {
      if (queues.get(workspace) === pending) queues.delete(workspace)
    })
    .catch(() => undefined)
  return pending
}
