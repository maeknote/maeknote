# Editor extensions

A note on disk is a Markdown file. While it is open, the editor works on a [Tiptap](https://tiptap.dev)
document. The extensions in this folder define what a note can contain, how each part is read from Markdown,
and how it is written back. [`index.ts`](./index.ts) puts them together for the app.

## The Markdown part works on its own

These files need only Tiptap, `tiptap-markdown`, and `markdown-it`. The slides kit (`src/slides-kit/`) uses
them outside the app, and they are under the MIT license.

| File                                                 | What it does                                                                                    |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| [`markdown.ts`](./markdown.ts)                       | `MaekMarkdown`, the `tiptap-markdown` extension with the rules below added                      |
| [`markdownComment.ts`](./markdownComment.ts)         | Keeps HTML comments as they are written                                                         |
| [`taskListMarkdown.ts`](./taskListMarkdown.ts)       | `MaekTaskList`: keeps empty `- [ ]` items, and splits a list that mixes tasks with normal items |
| [`image/imageMarkdown.ts`](./image/imageMarkdown.ts) | Tells images and videos on their own line from those inside a line, and writes both back        |
| [`image/imageSchema.ts`](./image/imageSchema.ts)     | The document nodes for these images                                                             |

```ts
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { MaekMarkdown } from './markdown'

const editor = new Editor({
  extensions: [StarterKit, MaekMarkdown.configure({ html: true })],
  content: 'Some **Markdown** <!-- and a comment -->'
})
const markdown = editor.storage.markdown.getMarkdown()
```

Properties at the top of a note (YAML frontmatter) never reach the editor.
[`src/shared/frontmatter.ts`](../../../../shared/frontmatter.ts) splits them off and puts them back, and it
changes single fields without touching the comments or the order of the rest.

## Change how something is written to Markdown

People keep years of notes in these files, and other programs read them too. Add a case to
`tests/unit/note-media-markdown.test.mjs` for new syntax, so that a note is the same after it was opened and
saved. If you change a file from the table above, run `npm run build:slides-kit` before `npm test`.
