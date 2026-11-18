export { revealInTree } from './utils/revealInTree'
export { getTreeIndex } from './utils/treeIndex'

// Main component
export { Explorer } from './Explorer'
export { WorkspaceStartupGate } from './WorkspaceStartupGate'

// Sub-components (for reuse)
export { FolderSelector } from './components/FolderSelector'
export { FileTree } from './components/FileTree'
export { FileNode } from './components/FileNode'

// Hooks
export { useOpenDirectory } from './hooks/useOpenDirectory'

// Stores (for cross-feature communication)
export { useWorkspaceStore } from './stores/workspaceStore'
export type { FileOpenIntent } from './stores/workspaceStore'
export { onTreeBatchApplied } from './utils/treeBatchEvents'
export type { AppliedBatch } from './utils/treeBatchEvents'

// Types
export type { FileNode as FileNodeType } from './types'
export type { ScanResult } from '@shared/types'

export { WorkspaceRuntime } from './WorkspaceRuntime'
