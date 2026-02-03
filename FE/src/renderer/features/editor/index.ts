// Main component
export { Editor } from './Editor'

// Sub-components
export { EditorPane } from './components/EditorPane'
export { TabBar } from './components/TabBar'
export { Tab } from './components/Tab'
export { TitleBar } from './components/TitleBar'
export { Breadcrumb } from './components/Breadcrumb'
export { NewNoteMenu } from './components/NewNoteMenu'
export { FilePicker } from './components/FilePicker'
export { TableOverlay, RowGrip, ColumnGrip, TableAddButtons, TableContextMenu } from './components/table'

// Hooks
export { useTestFile } from './hooks/useTestFile'
export { useTabBridge } from './hooks/useTabBridge'

// Stores
export { useTableStore } from './stores'
export { useTabStore, useTabs, useActiveTabId, useActiveTab, useDuplicateNames } from './stores/tabStore'

// Utils
export { getFileIcon } from './utils/fileIcons'
export { getDisplayName, toFileName } from './utils/displayName'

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
  TabItem,
  TableInfo,
  GripPosition,
  RowGripData,
  ColumnGripData,
  TableMenuAction,
} from './types'
