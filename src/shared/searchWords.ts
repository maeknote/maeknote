// Word-by-word search matching, shared by every search box and the page API.
// A query is split on whitespace; an item matches when it contains every word.

/** Comparable form of search text: NFC (Hangul from disk may be NFD) and lowercase. */
export function searchKey(text: string): string {
  return text.normalize('NFC').toLowerCase()
}

/** The query's words: normalized, split on whitespace, without empties or duplicates. */
export function searchWords(query: string): string[] {
  return [...new Set(searchKey(query).split(/\s+/).filter(Boolean))]
}

/**
 * Whether every word is a substring of at least one of the texts. With no
 * words there is nothing to filter by, so everything matches.
 */
export function matchesAllWords(
  texts: string | readonly string[],
  words: readonly string[]
): boolean {
  if (words.length === 0) return true
  const keys = (typeof texts === 'string' ? [texts] : texts).map(searchKey)
  return words.every((word) => keys.some((key) => key.includes(word)))
}
