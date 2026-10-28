/** Comparison keys only. Never write these back as disk paths. */
export const pathKey = (path: string): string => path.normalize('NFC')
export function nameKey(
  name: string,
  platform = typeof process !== 'undefined'
    ? process.platform
    : navigator.platform.toLowerCase().includes('mac')
      ? 'darwin'
      : 'linux'
): string {
  const key = pathKey(name)
  return platform === 'darwin' ? key.toLowerCase() : key
}
export function isPathAtOrUnder(path: string, parent: string): boolean {
  const key = pathKey(path)
  const prefix = pathKey(parent)
  return key === prefix || key.startsWith(`${prefix}/`)
}

const indexes = new WeakMap<readonly { id: string }[], Map<string, { id: string }>>()
export function normalizedPathIndex<T extends { id: string }>(files: readonly T[]): Map<string, T> {
  let index = indexes.get(files)
  if (!index) {
    index = new Map(files.map((file) => [pathKey(file.id), file]))
    indexes.set(files, index)
  }
  return index as Map<string, T>
}

export function rebasePath(path: string, oldPrefix: string, newPrefix: string): string {
  if (!isPathAtOrUnder(path, oldPrefix)) return path
  return (
    newPrefix +
    path
      .split('/')
      .slice(oldPrefix.split('/').length)
      .map((part) => `/${part}`)
      .join('')
  )
}
