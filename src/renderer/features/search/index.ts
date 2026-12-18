export {
  SEARCH_TUNING,
  getWorkspaceSearchIndex,
  getFileListSearchIndex,
  indexFiles,
  createFuse,
  scoreFiles,
  getNameMatchIndices,
  getPathMatchIndices
} from './utils/fuzzySearch'
export type { IndexedFile, RankedResult } from './utils/fuzzySearch'
export { searchWords, matchesAllWords } from '@shared/searchWords'
export { HighlightMatch } from './utils/highlightMatch'
export { useRecentFilesStore, recencyScoreFor, topRecentsFrom } from './stores/recentFilesStore'
