/** .md 파일은 확장자 없이 표시, 나머지는 그대로 */
export function getDisplayName(fileName: string): string {
  if (fileName.toLowerCase().endsWith('.md') && fileName.length > 3) {
    return fileName.slice(0, -3)
  }
  return fileName
}

/** 편집된 제목을 실제 파일명으로 변환 (원본 파일명 기준) */
export function toFileName(displayName: string, originalFileName: string): string {
  if (originalFileName.toLowerCase().endsWith('.md') && originalFileName.length > 3) {
    return displayName + '.md'
  }
  return displayName
}
