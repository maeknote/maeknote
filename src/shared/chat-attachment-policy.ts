export const CHAT_ATTACHMENT_ALLOWED_EXTENSIONS = new Set(['.md', '.markdown', '.mdx'])

export const CHAT_ATTACHMENT_MAX_BYTES = 500_000

export type ChatAttachmentValidationCode =
  | 'UNSUPPORTED_FILE_TYPE'
  | 'FILE_TOO_LARGE'
  | 'BINARY_FILE'

export function isChatAttachmentExtensionAllowed(fileNameOrPath: string): boolean {
  const fileName = fileNameOrPath.split(/[/\\]/).pop() ?? fileNameOrPath
  const dotIndex = fileName.lastIndexOf('.')
  if (dotIndex <= 0) return false
  const ext = fileName.slice(dotIndex).toLowerCase()
  return CHAT_ATTACHMENT_ALLOWED_EXTENSIONS.has(ext)
}

export function getChatAttachmentValidationMessage(code: ChatAttachmentValidationCode): string {
  switch (code) {
    case 'UNSUPPORTED_FILE_TYPE':
      return 'Only Markdown files can be attached right now.'
    case 'FILE_TOO_LARGE':
      return 'This file is too large to attach.'
    case 'BINARY_FILE':
      return 'Binary files are not supported for chat attachment.'
  }
}
