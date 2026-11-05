// Errors the page API returns as `{ error, message, reason? }`.
// Codes match the web version so the same page handles both apps.

export type PageErrorCode =
  | 'bad_request'
  | 'forbidden'
  | 'out_of_scope'
  | 'permission_denied'
  | 'read_only'
  | 'not_found'
  | 'mount_not_found'
  | 'resource_not_found'
  | 'conflict'
  | 'too_large'
  | 'unsupported_format'
  | 'invalid_json'
  | 'invalid_text'
  | 'unsupported'
  | 'too_many_requests'
  | 'internal'

export type ConflictReason = 'changed' | 'deleted'

export class PageError extends Error {
  constructor(
    readonly status: number,
    readonly code: PageErrorCode,
    message: string,
    readonly reason?: ConflictReason
  ) {
    super(message)
    this.name = 'PageError'
  }
}

export const pageError = (status: number, code: PageErrorCode, message: string): PageError =>
  new PageError(status, code, message)

export const badRequest = (message: string): PageError => new PageError(400, 'bad_request', message)

export const conflict = (reason: ConflictReason, message: string): PageError =>
  new PageError(409, 'conflict', message, reason)

function errno(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null
    ? (error as NodeJS.ErrnoException).code
    : undefined
}

export function isErrno(error: unknown, code: string): boolean {
  return errno(error) === code
}

/** Maps a Node fs error onto a page API error. */
export function fsError(error: unknown, what: string): PageError {
  switch (errno(error)) {
    case 'ENOENT':
      return new PageError(404, 'not_found', `${what}: not found`)
    case 'EACCES':
    case 'EPERM':
      return new PageError(403, 'forbidden', `${what}: permission denied`)
    case 'ENOTDIR':
      return new PageError(400, 'bad_request', `${what}: not a folder`)
    case 'EISDIR':
      return new PageError(400, 'bad_request', `${what}: is a folder`)
    default:
      return new PageError(
        500,
        'internal',
        `${what}: ${error instanceof Error ? error.message : 'unknown error'}`
      )
  }
}
