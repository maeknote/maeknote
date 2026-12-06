import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import { isAbsolute, join } from 'node:path'
import { z } from 'zod'
import { IPC_CHANNELS as C } from '../../shared/constants'
import { FileAuthority } from './fileAuthority'
import { assertPublicPath, pathContains } from './paths'

const object = z.record(z.string(), z.unknown())
const text = z.string().min(1).max(16384)
const texts = z.array(text).max(10000)
type Incoming = IpcMainEvent | IpcMainInvokeEvent

const workspaceRequests = new Set<string>([
  C.BACKLINKS_GET,
  C.BACKLINKS_REBUILD,
  C.DB_CREATE,
  C.DB_ENSURE_WORKSPACE,
  C.DB_DELETE,
  C.DB_GET_ALL,
  C.DB_UPDATE_SCHEMA,
  C.DB_UPDATE_VIEW_TYPE,
  C.DB_SET_ACTIVE_VIEW,
  C.DB_CREATE_VIEW,
  C.DB_UPDATE_VIEW,
  C.DB_DELETE_VIEW,
  C.DB_GET_ROWS,
  C.DB_SYNC,
  C.DB_ADD_ROW,
  C.DB_UPDATE_CELL,
  C.DB_DELETE_ROW,
  C.DB_INSERT_ROW,
  C.DB_REORDER_ROWS,
  C.DB_APPLY_KANBAN_DROP,
  C.DB_RENAME_ROW,
  C.DB_RENAME,
  C.TABS_SAVE_SESSION,
  C.TABS_LOAD_SESSION,
  C.RECENT_FILES_SAVE,
  C.RECENT_FILES_APPLY,
  C.EDITOR_STATE_LOAD,
  C.EDITOR_STATE_PATCH,
  C.RECENT_FILES_LOAD,
  C.FOLDER_APPEARANCE_SAVE,
  C.FOLDER_APPEARANCE_LOAD,
  C.FAVORITES_SAVE,
  C.FAVORITES_LOAD,
  C.WINDOW_OPEN_WORKSPACE_IN_NEW_WINDOW,
  C.TAB_SESSION_GET_ROLE,
  C.MAEK_INIT
])
const reads = new Set<string>([
  C.FILE_READ,
  C.FILE_GET_VIEW_KIND,
  C.FILE_READ_PREVIEW_SOURCE,
  C.MEDIA_OPEN_STREAM,
  C.CUSTOM_PAGE_OPEN_BROWSER,
  C.CUSTOM_PAGE_IS_SELF_SAVE,
  C.FILE_OPEN_IN_DEFAULT_APP,
  C.FILE_REVEAL,
  C.XLSX_READ_PREVIEW
])
const writes = new Set<string>([C.FILE_WRITE, C.CSV_WRITE, C.FILE_CREATE])
const senderOnly = new Set<string>([
  C.OPEN_DIRECTORY,
  C.PICK_DIRECTORY,
  C.SESSION_GET_LAST_WORKSPACE,
  C.WINDOW_GET_LAUNCH_CONTEXT,
  C.WINDOW_SET_PINCH_ZOOM_ENABLED,
  C.WINDOW_OPEN_EXTERNAL_URL,
  C.WORKSPACE_CANCEL_OPEN,
  C.WORKSPACE_GET_BOOTSTRAP_STATE,
  C.WATCH_STOP,
  C.FS_RESCAN_WORKSPACE,
  C.CUSTOM_PAGE_STOP_BROWSER,
  C.CUSTOM_PAGE_UNMOUNT,
  C.CUSTOM_PAGE_STATE,
  C.CUSTOM_PAGE_DECIDE,
  C.CUSTOM_PAGE_SET_GRANT,
  C.FILE_DISCARD_SNAPSHOTS,
  C.FILE_RESTORE_SNAPSHOT,
  C.EDITOR_OPEN_IMAGE_DIALOG,
  C.MEDIA_CLOSE_STREAM,
  C.CLIPBOARD_READ_FILE_PATHS,
  C.SETTINGS_GET_APP_SETTINGS,
  C.SETTINGS_SET_APP_SETTINGS,
  C.SETTINGS_GET_WORKSPACE_FOLDERS,
  C.SETTINGS_REMOVE_WORKSPACE_FOLDER,
  C.WORKSPACE_GET_ALL,
  C.WORKSPACE_UNREGISTER,
  C.GET_APP_VERSION,
  C.UPDATE_STATE_GET,
  C.UPDATE_STATE_SET,
  C.UPDATE_INSTALL_NOW,
  C.UPDATE_CHECK,
  C.ONBOARDING_GET_SEEN,
  C.ONBOARDING_SET_SEEN,
  C.XLSX_CANCEL_PREVIEW,
  C.AGENT_SKILLS_GET_STATUS,
  C.AGENT_SKILLS_INSTALL,
  C.AGENT_SKILLS_UNINSTALL,
  C.AGENT_SKILLS_GET_PROMPT,
  C.AGENT_SKILLS_GET_SOURCE,
  C.AGENT_SKILLS_REVEAL
])

export class IpcFilePolicy {
  private readonly pasteUntil = new Map<number, number>()
  constructor(
    private readonly files: FileAuthority,
    private readonly defaultParent: string
  ) {}

  nativePaste(owner: number): void {
    this.pasteUntil.set(owner, Date.now() + 2000)
  }
  hasNativePaste(owner: number): boolean {
    return (this.pasteUntil.get(owner) ?? 0) >= Date.now()
  }

  mutation(event: Incoming, channel: string, args: unknown[]): void {
    if (!writes.has(channel)) throw new Error('This channel has no atomic write policy')
    const request = object.parse(args[0])
    this.files.check(event.sender.id, text.parse(request.filePath), 'write')
  }

  sync(event: IpcMainEvent, channel: string): void {
    if (
      channel === C.UI_RESTORE_CSV_VIEW ||
      channel === C.DIAGNOSTICS_RECORD ||
      channel === C.NATIVE_PASTE ||
      channel === C.NATIVE_REGISTER_FILE
    )
      return
    if (channel === C.EDITOR_READ_CLIPBOARD_SOURCES && this.hasNativePaste(event.sender.id)) return
    throw new Error('A native paste action is required')
  }

  async authorize(event: Incoming, channel: string, args: unknown[]): Promise<void> {
    const owner = event.sender.id
    if (channel === C.CLIPBOARD_READ_FILE_PATHS && !this.hasNativePaste(owner))
      throw new Error('A native paste action is required')
    if (senderOnly.has(channel)) return
    const req = () => object.parse(args[0])
    const field = (name: string) => text.parse(req()[name])
    if (workspaceRequests.has(channel)) {
      const root = this.files.requireRoot(field('workspacePath'))
      if (req().folderPath !== undefined) {
        const folder = field('folderPath')
        const actual = assertPublicPath(isAbsolute(folder) ? folder : join(root, folder))
        if (!pathContains(root, actual)) throw new Error('Folder is outside the workspace')
      }
      return
    }
    if (reads.has(channel)) {
      this.files.check(owner, field('filePath'))
      return
    }
    if (writes.has(channel)) {
      this.files.check(owner, field('filePath'), 'write')
      return
    }
    switch (channel) {
      case C.WATCH_UPDATE_SCOPE:
        for (const key of ['openFilePaths', 'databaseFolderPaths', 'expandedFolderPaths'])
          for (const path of texts.parse(req()[key])) this.files.check(owner, path)
        return
      case C.FS_RESCAN_DIRECTORY:
      case C.FS_SCAN_FOLDER:
        this.files.requireRoot(field('rootPath'))
        this.files.check(owner, field('absPath'))
        return
      case C.FS_RECONCILE_DIRECTORIES:
        this.files.requireRoot(field('rootPath'))
        for (const directory of z.array(object).max(10000).parse(req().directories)) {
          this.files.check(owner, text.parse(directory.path))
          for (const path of texts.parse(directory.knownChildren)) this.files.check(owner, path)
        }
        return

      case C.SESSION_SET_LAST_WORKSPACE:
      case C.WATCH_START:
        this.files.requireRoot(text.parse(args[0]))
        return
      case C.SETTINGS_ADD_WORKSPACE_FOLDER:
        this.files.requireRoot(field('folderPath'))
        return
      case C.WINDOW_SET_WORKSPACE_CONTEXT:
        if (req().workspacePath !== null) this.files.requireRoot(field('workspacePath'))
        return
      case C.WORKSPACE_OPEN_PATH:
        this.files.requireRoot(field('path'))
        return
      case C.WORKSPACE_REGISTER:
        this.files.requireRoot(text.parse(object.parse(req().workspace).path))
        return
      case C.EXPLORER_GET_SETTINGS:
      case C.EXPLORER_SET_SETTINGS:
      case C.EXPLORER_LIST_HIDDEN:
        this.files.requireRoot(field('rootPath'))
        return
      case C.WORKSPACE_CREATE_INITIAL:
        this.files.requireCreationParent(owner, field('parentPath'), this.defaultParent)
        return
      case C.WINDOW_OPEN_PATH_IN_NEW_WINDOW:
        this.files.requireRoot(field('workspacePath'))
        this.files.check(owner, field('targetPath'))
        return
      case C.FOLDER_CREATE:
        this.files.check(owner, field('folderPath'), 'write')
        return
      case C.FILE_MOVE:
        await this.files.tree(owner, field('sourcePath'), 'write')
        this.files.check(owner, field('destPath'), 'write')
        return
      case C.FILE_DELETE:
        await this.files.tree(owner, field('filePath'), 'write')
        return
      case C.FILE_COPY:
      case C.FILE_IMPORT:
        await this.files.tree(
          owner,
          field('sourcePath'),
          channel === C.FILE_IMPORT ? 'source' : 'read'
        )
        this.files.check(owner, field('destDir'), 'write')
        return
      case C.FS_STAT_BATCH:
        for (const path of texts.max(256).parse(args[0])) this.files.check(owner, path)
        return
      case C.FS_PATHS_EXIST:
        for (const path of texts.parse(args[0])) this.files.check(owner, path)
        z.object({ match: z.enum(['exact', 'openable']).optional() })
          .strict()
          .optional()
          .parse(args[1])
        return
      case C.FILE_VALIDATE_UNDO:
        for (const path of texts.parse(req().paths)) this.files.check(owner, path, 'write')
        return
      case C.EDITOR_IMPORT_NOTE_IMAGES:
        this.files.check(owner, field('notePath'), 'write')
        for (const source of z.array(object).max(1000).parse(req().sources))
          if (source.kind === 'file') this.files.check(owner, text.parse(source.filePath), 'source')
        return
      default:
        throw new Error('This IPC channel has no access policy')
    }
  }
}
