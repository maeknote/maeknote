// Explorer settings, hidden files, folder icons and favorites.

/** Per-workspace explorer preferences (`.maek/explorer-settings.json`). */
export interface ExplorerSettings {
  watchMode?: 'native' | 'polling'
  excludePatterns?: string[]
  respectGitignore?: boolean
  /** Show every dot-prefixed file/folder. Fixed exclusions (`.git`, ...) are unaffected. */
  showHiddenFiles: boolean
  /** Workspace-relative paths of hidden entries shown even when `showHiddenFiles` is off. */
  shownHiddenPaths: string[]
  /**
   * Workspace-relative folders whose "large folder, exclude it?" hint the user
   * dismissed. The hint never comes back for these.
   */
  dismissedFolderHints?: string[]
  /**
   * Workspace-relative folders that are listed but not read until opened in
   * the tree. Their notes still count for backlinks and All notes.
   */
  deferredFolders?: string[]
}

/** A dot-prefixed entry found in the workspace, for the settings list. */
export interface HiddenEntry {
  /** Workspace-relative, '/'-separated path. */
  path: string
  isDir: boolean
}

export type ListHiddenEntriesResult =
  | { success: true; entries: HiddenEntry[]; truncated: boolean }
  | { success: false; error: string }

export type GetExplorerSettingsResult =
  | { success: true; settings: ExplorerSettings }
  | { success: false; error: string }

export interface SetExplorerSettingsRequest {
  rootPath: string
  settings: ExplorerSettings
}

export type SetExplorerSettingsResult =
  | { success: true; settings: ExplorerSettings }
  | { success: false; error: string }

export type FolderIconId =
  | 'star'
  | 'bookmark'
  | 'flag'
  | 'tag'
  | 'archive'
  | 'inbox'
  | 'home'
  | 'heart'
  | 'calendar'
  | 'clock'
  | 'map'
  | 'plane'
  | 'school'
  | 'book'
  | 'library'
  | 'notes'
  | 'writing'
  | 'idea'
  | 'work'
  | 'team'
  | 'meeting'
  | 'tasks'
  | 'goals'
  | 'finance'
  | 'code'
  | 'terminal'
  | 'database'
  | 'tools'
  | 'design'
  | 'media'
  | 'pin'
  | 'bell'
  | 'alert'
  | 'checkCircle'
  | 'trophy'
  | 'award'
  | 'rocket'
  | 'sparkles'
  | 'search'
  | 'settings'
  | 'folder'
  | 'fileText'
  | 'fileCode'
  | 'files'
  | 'copy'
  | 'link'
  | 'globe'
  | 'building'
  | 'factory'
  | 'landmark'
  | 'chartBar'
  | 'chartPie'
  | 'trendingUp'
  | 'listChecks'
  | 'clipboardCheck'
  | 'kanban'
  | 'timeline'
  | 'calendarDays'
  | 'timer'
  | 'hourglass'
  | 'mail'
  | 'message'
  | 'send'
  | 'phone'
  | 'video'
  | 'mic'
  | 'camera'
  | 'music'
  | 'headphones'
  | 'brush'
  | 'paintbrush'
  | 'shapes'
  | 'layers'
  | 'wand'
  | 'brain'
  | 'microscope'
  | 'flask'
  | 'calculator'
  | 'sigma'
  | 'atom'
  | 'cpu'
  | 'server'
  | 'hardDrive'
  | 'cloud'
  | 'wifi'
  | 'bug'
  | 'gitBranch'
  | 'gitPullRequest'
  | 'shield'
  | 'lock'
  | 'key'
  | 'fingerprint'
  | 'hammer'
  | 'package'
  | 'box'
  | 'truck'
  | 'shopping'
  | 'gift'
  | 'coffee'
  | 'utensils'

export type FolderIconColor = 'accent' | 'red' | 'blue' | 'green' | 'purple' | 'orange' | 'pink'

export interface FolderAppearance {
  icon: FolderIconId
  iconColor: FolderIconColor
}

export interface FolderAppearanceData {
  version: number
  folders: Record<string, FolderAppearance>
}

export type SaveFolderAppearanceResult = { success: true } | { success: false; error: string }

export type LoadFolderAppearanceResult =
  | { success: true; data: FolderAppearanceData }
  | { success: false; error: string }

/** Sidebar favorites (.maek/favorites.json). Items are workspace-relative paths in display order. */
export interface FavoritesData {
  version: number
  items: string[]
}

export type SaveFavoritesResult = { success: true } | { success: false; error: string }

export type LoadFavoritesResult =
  | { success: true; data: FavoritesData }
  | { success: false; error: string }
