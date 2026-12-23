/** Display .md files without extension, keep others as-is */
export function getDisplayName(fileName: string): string {
  if (fileName.toLowerCase().endsWith('.md') && fileName.length > 3) {
    return fileName.slice(0, -3)
  }
  return fileName
}
