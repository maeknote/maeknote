// A row's key is its file name; in "All notes" it is a workspace-relative
// path such as "projects/Plan.md". The title is always the bare file name.

/** "projects/Plan.md" → "Plan". */
export function rowTitle(fileName: string): string {
  return fileName.slice(fileName.lastIndexOf('/') + 1).replace(/\.md$/i, '')
}

/** "projects/Plan.md" → "projects"; '' for a direct child of the database folder. */
export function rowFolder(fileName: string): string {
  const slash = fileName.lastIndexOf('/')
  return slash === -1 ? '' : fileName.slice(0, slash)
}

/** The file-open intent fields for a row file at `filePath` (absolute). */
export function rowOpenNames(filePath: string): { fileName: string; parentName: string } {
  const segments = filePath.split('/')
  return {
    fileName: segments[segments.length - 1] ?? '',
    parentName: segments[segments.length - 2] ?? ''
  }
}
