// Typings for the Maek page helper (`<script src="_api/page.js">`), API version 1.
// Keep in sync with src/main/preview/customPages/pageHelper.ts (checked by a test).

type MaekPageTarget =
  | { path: string; resource?: undefined }
  | { resource: string; path?: undefined }

interface MaekPageStatusEvent {
  state: 'saving' | 'saved' | 'error'
  error: Error | null
}

declare class MaekPageError extends Error {
  status: number
  code: string
  reason?: string
}
declare class MaekPageConflict extends MaekPageError {
  document: MaekDocument | null
  /** Re-reads the current value from disk so the page can apply its change again. */
  latest(): Promise<MaekDocument>
}
declare class MaekPagePermissionDenied extends MaekPageError {}
declare class MaekPageOutOfScope extends MaekPageError {}
declare class MaekPageUnsupportedFormat extends MaekPageError {}

interface MaekDocument<T = unknown> {
  page: MaekPageClient
  /** `{ path }` on a free page, `{ resource }` on a manifest page. */
  target: MaekPageTarget
  value: T
  /** Opaque version; the helper sends it back on save. */
  version: string | null
  /** True when the document is JSON. */
  json: boolean
  readonly path: string | null
  readonly resource: string | null
  url(): string
  content(): unknown
  /** Replaces value AND version with the disk contents. */
  reload(): Promise<this>
  /** Rejects with `MaekPage.Conflict` if the file changed since it was read. */
  save(): Promise<this>
}

type MaekNoteScalar = string | number | boolean | null

/** One test on a frontmatter key or on file.path / file.name / file.folder / file.mtime. */
type MaekNoteCondition =
  | MaekNoteScalar // equality; on a list it means "contains"; null means "missing"
  | {
      eq?: MaekNoteScalar
      ne?: MaekNoteScalar
      in?: MaekNoteScalar[]
      /** The list contains this value (tags). */
      has?: MaekNoteScalar
      exists?: boolean
      gt?: string | number
      gte?: string | number
      lt?: string | number
      lte?: string | number
      startsWith?: string
      /** Case-insensitive substring; on a list, any item. */
      contains?: string
      /** Every whitespace-separated word appears, in any order (case-insensitive; on a list, any item per word). For search boxes. */
      words?: string
    }

interface MaekNoteQuery {
  /** Workspace-relative folder to scan, with subfolders. Default: the whole workspace. */
  from?: string
  /** Every condition must match. Keys are frontmatter keys or file.path, file.name, file.folder, file.mtime. */
  where?: Record<string, MaekNoteCondition>
  /** Missing values sort last. Default: file.path ascending. */
  sort?: Array<{ key: string; dir?: 'asc' | 'desc' }>
  /** Default 500, at most 5000. */
  limit?: number
}

interface MaekNote {
  /** Workspace-relative path, forward slashes. */
  path: string
  /** File name without .md. */
  title: string
  /** ISO 8601 modification time. */
  mtime: string
  /** YAML frontmatter as JSON. Dates are "YYYY-MM-DD" strings. */
  frontmatter: Record<string, unknown>
}

interface MaekNoteQueryResult {
  notes: MaekNote[]
  /** Matches before limit. */
  total: number
  /** Notes with frontmatter that were scanned, before where. */
  scanned: number
  /** Frontmatter keys in the scanned notes, most used first: column candidates. */
  keys: Array<{ key: string; count: number }>
}

type MaekLinkKind = 'note' | 'file' | 'folder' | 'missing'

interface MaekNoteLinks {
  /** Workspace-relative path of the note asked about. */
  path: string
  /** Links written in this note (not images), one entry per target. */
  outgoing: Array<{ path: string; title: string; kind: MaekLinkKind; lines: number[] }>
  /** Notes that link to this note, with the plain text of each linking line. */
  backlinks: Array<{ path: string; title: string; snippets: Array<{ line: number; text: string }> }>
}

interface MaekLinkGraphQuery {
  /** Folder whose notes are the sources, with subfolders. Default: the whole workspace. */
  from?: string
  /** Targets that do not exist (default true); files and folders such as PDFs and databases (default false). */
  include?: { missing?: boolean; files?: boolean }
  /** Most connected nodes kept. Default 2000, at most 10000. */
  limit?: number
}

interface MaekLinkGraphNode {
  /** Workspace-relative path: the node id. */
  path: string
  /** File name without .md. */
  title: string
  /** Folder of the file ('' at the workspace root). */
  folder: string
  kind: MaekLinkKind
  /** Distinct targets this node links to (edges out). */
  outgoing: number
  /** Distinct notes linking here (edges in). */
  backlinks: number
}

interface MaekLinkGraph {
  /** Every note under `from` (orphans included) plus the targets of their links. */
  nodes: MaekLinkGraphNode[]
  /** One edge per source → target pair; `count` links in the source. */
  edges: Array<{ source: string; target: string; count: number }>
  /** Nodes before limit. */
  total: number
  truncated: boolean
}

interface MaekPageClient {
  mode: 'free' | 'manifest'
  /** False until the user allows the first save of a free page. */
  granted: boolean
  /** Whether the workspace permits writes at all. */
  writable: boolean
  pageId: string | null
  apiVersion: number
  /** True once the user allowed this page to read note properties across the workspace. */
  readGranted: boolean
  on(type: 'status', listener: (event: MaekPageStatusEvent) => void): () => void
  on(type: 'activity', listener: (active: boolean) => void): () => void
  /** Calls back with true while the page is visible in the app. */
  onActivity(listener: (active: boolean) => void): () => void
  /** A JSON file by path (free pages). */
  json<T = unknown>(path: string): Promise<MaekDocument<T>>
  /** A text file by path (free pages): CSV, Markdown, HTML, YAML, text. */
  text(path: string): Promise<MaekDocument<string>>
  /** A resource declared in the page manifest. */
  resource<T = unknown>(name: string): Promise<MaekDocument<T>>
  /** Creates a file that must not exist yet. */
  create(path: string, content: unknown): Promise<MaekDocument>
  /** Saves several documents together: all of them or none. */
  saveAll(docs: MaekDocument[]): Promise<MaekDocument[]>
  /**
   * Notes with YAML frontmatter across the workspace (read-only). The first call
   * asks the user once; a refusal rejects with MaekPage.PermissionDenied.
   * Notes without frontmatter, hidden and ignored folders are never included.
   */
  query(query?: MaekNoteQuery): Promise<MaekNoteQueryResult>
  /**
   * One note's outgoing links and backlinks from the app's link index
   * (workspace-relative path). Same one-time read permission as query().
   */
  links(path: string): Promise<MaekNoteLinks>
  /** Notes and the links between them. Same read permission as query(). */
  linkGraph(query?: MaekLinkGraphQuery): Promise<MaekLinkGraph>
  /**
   * Opens a workspace file in a Maek Note tab ('preview' by default, 'pin' keeps
   * the tab). Call it from a click: at most one open per 300 ms.
   */
  openNote(path: string, mode?: 'preview' | 'pin'): Promise<void>
}

interface MaekPageStatic {
  apiVersion: number
  connect(): Promise<MaekPageClient>
  Error: typeof MaekPageError
  Conflict: typeof MaekPageConflict
  PermissionDenied: typeof MaekPagePermissionDenied
  OutOfScope: typeof MaekPageOutOfScope
  UnsupportedFormat: typeof MaekPageUnsupportedFormat
}

/** Undefined outside Maek Note; check `window.MaekPage` first. */
declare const MaekPage: MaekPageStatic
interface Window {
  MaekPage?: MaekPageStatic
}
