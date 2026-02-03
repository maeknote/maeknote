// Main component
export { Editor } from './Editor'

// Sub-components
export { EditorPane } from './components/EditorPane'
export { TableOverlay, RowGrip, ColumnGrip, TableAddButtons, TableContextMenu } from './components/table'

// Hooks
export { useTestFile } from './hooks/useTestFile'

// Stores
export { useTableStore } from './stores'

// Extensions
export { getEditorExtensions } from './extensions'
export {
  MaekTable,
  executeTableAction,
  addRowToTable,
  addColumnToTable,
} from './extensions/table'

// Types
export type {
  EditorContent,
  EditorState,
  EditorPaneProps,
  Editor as EditorType,
  JSONContent,
  TableInfo,
  GripPosition,
  RowGripData,
  ColumnGripData,
  TableMenuAction,
} from './types'
