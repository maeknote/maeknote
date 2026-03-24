// Main component
export { Editor } from './Editor'

// Sub-components
export { EditorPane } from './components/EditorPane'
export { TabBar } from './components/TabBar'
export { Tab } from './components/Tab'
export { TitleBar } from './components/TitleBar'
export { FrontmatterPanel } from './components/FrontmatterPanel'
export { Breadcrumb } from './components/Breadcrumb'
export { NewNoteMenu } from './components/NewNoteMenu'
export { FilePicker } from './components/FilePicker'
export {
  TableOverlay,
  RowGrip,
  ColumnGrip,
  TableAddButtons,
  TableContextMenu
} from './components/table'
export { BubbleToolbar } from './components/bubble-toolbar'
export { LinkHoverMenu } from './components/link-hover-menu'
export { SlashMenu } from './components/slash-menu'

// Hooks
export { useTabBridge } from './hooks/useTabBridge'
export { useTabPersistence } from './hooks/useTabPersistence'
export { useAutoSave, useAutoSaveStore } from './hooks/useAutoSave'
export { useExternalFileSync } from './hooks/useExternalFileSync'

// Stores
export { useTableStore } from './stores'
export {
  useTabStore,
  useTabs,
  useActiveTabId,
  useActiveTab,
  useDuplicateNames
} from './stores/tabStore'

// Utils
export { getFileIcon } from './utils/fileIcons'
export { getDisplayName, toFileName } from './utils/displayName'

// Extensions
export { getEditorExtensions } from './extensions'
export { MaekTable, executeTableAction, addRowToTable, addColumnToTable } from './extensions/table'
export { MathBlock } from './extensions/math-block'
export { SlashCommand } from './extensions/slash-command'

// Types
export type {
  EditorContent,
  EditorState,
  EditorPaneProps,
  Editor as EditorType,
  JSONContent,
  PreviewFormat,
  TabItem,
  TableInfo,
  GripPosition,
  RowGripData,
  ColumnGripData,
  TableMenuAction
} from './types'
