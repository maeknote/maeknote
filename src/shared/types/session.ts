// Open tabs, splits and recent files, saved per workspace.

/**
 * Tab session role for a window relative to a workspace.
 * - 'owner': may write tabs.json. Exactly one owner per workspace at any time.
 * - 'follower': restores tabs.json on start but does not save.
 */
export type TabSessionRole = 'owner' | 'follower'

export interface GetTabSessionRoleRequest {
  workspacePath: string
}

export type GetTabSessionRoleResult =
  | { success: true; role: TabSessionRole }
  | { success: false; error: string }

export interface TabSessionRoleChangedPayload {
  workspacePath: string
  role: TabSessionRole
}

export interface PersistedTab {
  id: string
  name: string
  parentName: string
  isEphemeral: boolean
  collapsedHeadings?: string[]
  /**
   * Content kind persisted alongside the tab so non-file tabs (e.g. database folders)
   * can be restored without re-running `FILE_GET_VIEW_KIND`, which rejects non-files.
   * Optional for backward compatibility with sessions saved before this field existed.
   */
  /** Older sessions may also hold the removed 'meeting' and 'workspace-settings' kinds. */
  viewKind?: string
}

export interface PersistedTabGroup {
  id: string
  title: string
  color: string
  tabIds: string[]
  collapsed: boolean
}

export type PersistedEditorSplitLayout =
  | 'single'
  | 'columns-2'
  | 'columns-3'
  | 'rows-2'
  | 'rows-3'
  | 'grid-2x2'

export interface PersistedEditorSplitPane {
  id: string
  tabIds: string[]
  activeTabId: string | null
}

export interface PersistedEditorSplitState {
  layout: PersistedEditorSplitLayout
  activePaneId: string
  panes: PersistedEditorSplitPane[]
  sizes?: Record<string, number[]>
}

export interface PersistedLayoutSplit {
  type: 'split'
  id: string
  /** row = side by side, column = stacked. */
  direction: 'row' | 'column'
  /** Share of each child, totalling 100. */
  sizes: number[]
  children: PersistedLayoutNode[]
}

export type PersistedLayoutNode = { type: 'pane'; paneId: string } | PersistedLayoutSplit

/** One tab: its panes (document references) and how they are arranged. */
export interface PersistedViewGroup {
  id: string
  title: string
  panes: PersistedEditorSplitPane[]
  activePaneId: string
  tree: PersistedLayoutNode
}

export interface TabSession {
  version: number
  activeTabId?: string | null
  tabs: PersistedTab[]
  tabGroups?: PersistedTabGroup[]
  editorSplit?: PersistedEditorSplitState
  viewGroups?: PersistedViewGroup[]
  activeViewGroupId?: string
}

export type SaveTabSessionResult = { success: true } | { success: false; error: string }

export type LoadTabSessionResult =
  | { success: true; session: TabSession }
  | { success: false; error: string }

export interface RecentFileEntry {
  lastOpenedAt: number
  openCount: number
}

export interface RecentFilesData {
  version: number
  entries: Record<string, RecentFileEntry>
}

export type SaveRecentFilesResult = { success: true } | { success: false; error: string }

export type ApplyRecentFilesResult =
  | { success: true; data: RecentFilesData }
  | { success: false; error: string }

export type LoadRecentFilesResult =
  | { success: true; data: RecentFilesData }
  | { success: false; error: string }
