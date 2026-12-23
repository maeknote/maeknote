# Search

Every search box in the app matches a query the same way: the query is split
into words on whitespace, and an item matches when it contains **every** word,
in any order. `vision meeting` and `meeting vision` both find
`2026-11-03-robot-vision-project-meeting.md`.

## Words

`src/shared/searchWords.ts` (shared by renderer and main):

- `searchWords(query)`: NFC-normalizes (file names from disk may be NFD Hangul),
  lowercases, splits on whitespace, drops empty and repeated words. No words
  means no filter.
- `matchesAllWords(texts, words)`: every word is a substring of at least one of
  the texts. Short lists use this.

Every character is literal. `!`, `^`, `'`, `=`, `$`, `|` and `"` are not
operators; `!readme` searches for that text.

## File searches (fuzzy)

Cmd+P (`FilePicker`, also opened by the sidebar Search row, Change Note… and
Open to Side) and the Link to Note picker rank with Fuse
(`features/search/utils/fuzzySearch.ts`, `scoreFiles`):

- `useExtendedSearch` is on. `toFuseQuery` sends each word quoted (`"word"`),
  which Fuse matches fuzzily and literally, and escapes `|`. A word must match
  the file name or its workspace-relative path, so a folder name narrows the
  results (`work meeting`).
- Each word keeps the typo tolerance of the old single-query search
  (threshold 0.3): `metting vision` still finds the file.
- A one-character word cannot fuzzy-match (`minMatchCharLength` 2), so it is
  matched as a plain substring (`'"w"`). This matters for Korean, where one
  syllable is a common query.
- Score: the mean of the word scores, combined over name (0.7) and path (0.3).
  Recency breaks ties. A single word of two or more characters ranks exactly as
  before the word change.
- Highlights show every matched word; offsets are mapped back to the on-disk
  spelling.

## List searches (substring)

These use `matchesAllWords`:

| Search box                                 | Texts per item         |
| ------------------------------------------ | ---------------------- |
| Slash menu                                 | title and search terms |
| Cmd+P `>` command mode                     | command name           |
| Code block language menu                   | language id            |
| Database column picker (Filter/Sort menus) | column name            |
| Spreadsheet column filter values           | cell value             |
| Design Studio example commands             | command name           |

The slash menu allows spaces (`/heading 1`). Its `shouldShow`
(`slashQueryShows`) turns the menu off when the query starts with a space
(`a / b`) or matches no item, so Enter and typing behave normally after a slash
in prose; backspacing back to a match shows the menu again.

## HTML pages

The page API condition `{ words }` (`noteQuery.ts`) applies the same rule on the
main side: every word appears in the value, or on a list in any item. The
bundled Dataview template's title search uses it; the Graph template filters
node titles with the same rule inline (templates are standalone).

## Not word search

- Find in note (Cmd+F), Find in PDF, spreadsheet Find/Replace look for the exact
  phrase: they highlight positions and step between them, and Replace needs a
  literal.
- Database filter rules (`contains`) and the page API `contains` condition are
  filter conditions with substring meaning.

`node --test tests/unit/search-words.test.mjs` covers the matching rules.
