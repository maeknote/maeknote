// Typings for the Maek page helper (`<script src="_api/page.js">`), API version 1.
// Keep in sync with src/main/preview/customPages/pageHelper.ts (checked by a test).

type MaekPageTarget = { path: string; resource?: undefined } | { resource: string; path?: undefined }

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

interface MaekPageClient {
  mode: 'free' | 'manifest'
  /** False until the user allows the first save of a free page. */
  granted: boolean
  /** Whether the workspace permits writes at all. */
  writable: boolean
  pageId: string | null
  apiVersion: number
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
