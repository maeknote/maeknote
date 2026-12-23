// The shape of the tab store, one interface per slice.

import type {
  EditorSplitLayout,
  EditorSplitPane,
  FrontmatterViewMode,
  TabGroup,
  TabItem,
  TabOpenPayload,
  TabSaveState
} from '../../types'
import type {
  FileBaseline,
  TabSession,
  PersistedLayoutNode,
  PersistedViewGroup,
  PersistedTab,
  PersistedTabGroup
} from '@shared/types'

export interface ClosedTabSnapshot {
  tab: TabItem
  scrollTop: number
}

export interface CloseTabOptions {
  preserveInHistory?: boolean
}

/** Open documents: opening, focusing, closing, and reopening them. */
export interface DocumentsSlice {
  tabs: TabItem[]
  readonly activeTabId: string | null
  popupSessionRefs: Record<string, number>
  recentlyClosedTabs: ClosedTabSnapshot[]
  recentlyClosedViews: { view: PersistedViewGroup; documents: TabItem[]; index: number }[]
  applyDocumentUpdate: (update: (state: TabState) => Partial<Pick<TabState, 'tabs'>>) => void
  retainPopupSession: (sessionId: string) => void
  releasePopupSession: (sessionId: string) => void
  openTab: (
    id: string,
    name: string,
    parentName: string,
    payload: TabOpenPayload,
    isEphemeral: boolean,
    activate?: boolean
  ) => void
  setActiveTab: (id: string) => void
  pinTab: (id: string) => void
  closeTab: (id: string, options?: CloseTabOptions) => void
  closeTabs: (ids: string[], options?: CloseTabOptions) => void
  closeAllTabs: (options?: CloseTabOptions) => void
  reopenLastClosedTab: (documents?: TabItem[]) => boolean
}

/** The text of each open note, its unsaved changes, and what is known about the file on disk. */
export interface ContentSlice {
  updateBodyContent: (id: string, content: string) => void
  updateFrontmatterRaw: (id: string, raw: string) => void
  toggleFrontmatterExpanded: (id: string) => void
  setFrontmatterViewMode: (id: string, mode: FrontmatterViewMode) => void
  /** Re-align the dirty baseline to the current content without writing. */
  markSaved: (id: string) => void
  /**
   * Record a completed write. Uses the content snapshot that was written, not
   * the tab's current content, so input typed during the write stays dirty.
   */
  applySaveResult: (
    sessionId: string,
    written: {
      bodyContent: string
      frontmatterRaw: string | null
      fileContent: string
      baseline: FileBaseline
    }
  ) => void
  setTabSaveState: (sessionId: string, saveState: TabSaveState | undefined) => void
  reloadContent: (id: string, payload: TabOpenPayload) => void
  /**
   * Re-align the dirty baseline to a normalized snapshot (typically captured from
   * Tiptap immediately after mount). Sets bodyContent, savedBodyContent, and
   * diskNormalizedBody all to the same value so the tab is considered clean.
   */
  rebaseSaved: (id: string, normalizedBody: string) => void
  /**
   * Update the cached on-disk file content (raw, including frontmatter). Called after
   * we successfully write to disk and when an external change is detected.
   */
  setDiskFileContent: (id: string, raw: string) => void
}

/** Views and their panes. A view is one tab in the bar and shows one document or a split. */
export interface ViewsSlice {
  viewGroups: PersistedViewGroup[]
  activeViewGroupId: string
  /** The active view's preset name, or null for a shape built by hand. */
  readonly splitLayout: EditorSplitLayout | null
  readonly splitTree: PersistedLayoutNode
  readonly splitPanes: EditorSplitPane[]
  readonly activePaneId: string
  activateViewGroup: (id: string) => void
  closeViewGroup: (id: string) => void
  openAsSingle: (documentId: string) => void
  openInPane: (paneId: string, documentId: string) => void
  openPayloadInPane: (
    viewId: string,
    paneId: string,
    id: string,
    name: string,
    parentName: string,
    payload: TabOpenPayload
  ) => void
  /** Adds an empty pane right of this one and returns its ID, or null at the pane cap. */
  openPaneToSide: (paneId: string) => string | null
  setActivePane: (paneId: string) => void
  createSplitView: (layout: EditorSplitLayout) => void
  setSplitLayout: (layout: EditorSplitLayout) => void
  /** Splits one pane of the active view into a preset shape; new slots start empty. */
  splitPaneInto: (paneId: string, preset: Exclude<EditorSplitLayout, 'single'>) => void
  updateSplitSizes: (splitId: string, sizes: number[]) => void
  /** Moves a pane's document into its own single tab; defaults to the active view. */
  separatePane: (paneId: string, viewId?: string) => void
  /** Turn a split into single tabs, in pane order; the active note keeps the view ID. */
  separateView: (viewId: string) => void
  /** Apply a drop in one transaction: panes, tree, focus, a new document and a moved-out tab. */
  commitPaneDrop: (
    expected: PersistedViewGroup,
    change: {
      panes: PersistedViewGroup['panes']
      tree: PersistedLayoutNode
      activePaneId: string
      document?: TabItem
      removeViewId?: string
    }
  ) => boolean
}

/** The tab bar: the order of views and the colored groups they can be put in. */
export interface TabBarSlice {
  tabGroups: TabGroup[]
  reorderTabs: (fromIndex: number, toIndex: number) => void
  createTabGroup: (tabIds: string[]) => string | null
  moveTabToGroup: (tabId: string, groupId: string | null) => void
  moveTabToBarPosition: (tabId: string, position: number) => void
  moveTabToGroupAtIndex: (tabId: string, groupId: string, index: number) => void
  moveGroupToBarPosition: (groupId: string, position: number) => void
  updateTabGroup: (groupId: string, updates: Partial<Pick<TabGroup, 'title' | 'color'>>) => void
  toggleTabGroupCollapsed: (groupId: string) => void
  ungroupTabs: (groupId: string) => void
  setTabGroups: (groups: PersistedTabGroup[]) => void
}

/** Where each document was scrolled to, and how previews are zoomed and refreshed. */
export interface PreviewsSlice {
  scrollPositionsByTabId: Record<string, number>
  previewScalesByTabId: Record<string, number>
  updateScrollPosition: (id: string, scrollTop: number) => void
  updatePreviewScale: (id: string, scale: number) => void
  invalidatePreview: (id: string) => void
  setPreviewFormat: (id: string, previewFormat: TabItem['previewFormat']) => void
}

/** Tabs are identified by file path, so a rename or move rewrites every place that holds one. */
export interface PathsSlice {
  getTabsUnderPath: (pathPrefix: string) => TabItem[]
  renameTab: (oldId: string, newId: string, newName: string) => void
  rebasePaths: (oldPrefix: string, newPrefix: string) => void
}

/** What is written to .maek/tabs.json and restored from it. */
export interface SessionSlice {
  getSessionSnapshot: () => {
    tabs: PersistedTab[]
    tabGroups: PersistedTabGroup[]
    viewGroups: PersistedViewGroup[]
    activeViewGroupId: string
  }
  restoreSession: (session: TabSession, documents: TabItem[]) => void
}

export type TabState = DocumentsSlice &
  ContentSlice &
  ViewsSlice &
  TabBarSlice &
  PreviewsSlice &
  PathsSlice &
  SessionSlice

/** What every slice gets to work with. */
export interface TabStoreContext {
  get: () => TabState
  /** Changes the state and keeps the projections of the active view (panes, active tab) in step. */
  set: (update: Partial<TabState> | ((state: TabState) => Partial<TabState>)) => void
  /**
   * Text still in an input is saved before the panes on screen change. Returns true when there was
   * some: the action then runs by itself once it is saved, unless another change came first.
   */
  deferPendingViewChange: (action: () => void) => boolean
}
