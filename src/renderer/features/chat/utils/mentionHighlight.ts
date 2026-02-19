function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Convert plain text to HTML with highlighted @mentions.
 * Only file names present in `attachedFileNames` are highlighted;
 * arbitrary @words are left untouched.
 */
export function highlightMentions(text: string, attachedFileNames: Set<string>): string {
  const escaped = escapeHtml(text)

  // Match @filename or @filename:12-24
  const html = escaped.replace(/@([\w.-]+(?::\d+-\d+)?)/g, (match, ref: string) => {
    // Extract the filename part (before optional :lines)
    const fileName = ref.split(':')[0]
    if (attachedFileNames.has(fileName)) {
      return `<span class="mention-highlight">${match}</span>`
    }
    return match
  })

  // Trailing newline keeps backdrop height in sync with textarea
  return text.endsWith('\n') ? html : html + '\n'
}
