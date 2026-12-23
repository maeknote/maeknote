# Tiptap Reference

> Headless rich text editor framework built on ProseMirror - used in the Maek Note editor

- **Website**: https://tiptap.dev
- **Documentation**: https://tiptap.dev/docs/editor
- **GitHub**: https://github.com/ueberdosis/tiptap

---

## Installation

```bash
npm install @tiptap/react @tiptap/pm @tiptap/starter-kit
```

| Package               | Purpose                                   |
| --------------------- | ----------------------------------------- |
| `@tiptap/react`       | React bindings (useEditor, EditorContent) |
| `@tiptap/pm`          | ProseMirror dependencies                  |
| `@tiptap/starter-kit` | Common extensions bundle                  |

---

## Basic React Setup

```tsx
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'

function Editor() {
  const editor = useEditor({
    extensions: [StarterKit],
    content: '<p>Hello World!</p>'
  })

  return <EditorContent editor={editor} />
}
```

---

## Editor Configuration

| Option        | Type                          | Description                    |
| ------------- | ----------------------------- | ------------------------------ |
| `extensions`  | `Extension[]`                 | Required list of extensions    |
| `content`     | `string \| JSON`              | Initial content (HTML or JSON) |
| `editable`    | `boolean`                     | Allow editing                  |
| `autofocus`   | `boolean \| 'start' \| 'end'` | Focus on mount                 |
| `editorProps` | `EditorProps`                 | ProseMirror editor props       |
| `onUpdate`    | `({ editor }) => void`        | Content change callback        |

### EditorProps (ProseMirror)

```tsx
const editor = useEditor({
  extensions: [StarterKit],
  content: '',
  editorProps: {
    attributes: {
      class: 'prose prose-neutral max-w-none focus:outline-none'
    }
  }
})
```

---

## Editor Instance Properties

| Property      | Type      | Description                |
| ------------- | --------- | -------------------------- |
| `isEditable`  | `boolean` | Whether editing is enabled |
| `isEmpty`     | `boolean` | No content check           |
| `isFocused`   | `boolean` | Focus state                |
| `isDestroyed` | `boolean` | Instance destroyed         |

---

## Commands

### Basic Command

```tsx
editor.commands.setBold()
```

### Chained Commands

```tsx
editor.chain().focus().toggleBold().run()
```

Multiple commands execute in a single transaction.

### Common Commands

| Command                  | Description             |
| ------------------------ | ----------------------- |
| `setContent(content)`    | Replace entire document |
| `insertContent(content)` | Insert at cursor        |
| `clearContent()`         | Remove all content      |
| `focus()`                | Focus editor            |
| `blur()`                 | Remove focus            |
| `selectAll()`            | Select entire document  |

### Mark Commands

| Command             | Description          |
| ------------------- | -------------------- |
| `toggleBold()`      | Toggle bold mark     |
| `toggleItalic()`    | Toggle italic mark   |
| `toggleStrike()`    | Toggle strikethrough |
| `toggleCode()`      | Toggle inline code   |
| `setLink({ href })` | Apply link           |
| `unsetLink()`       | Remove link          |

### Node Commands

| Command                    | Description            |
| -------------------------- | ---------------------- |
| `toggleHeading({ level })` | Toggle heading (1-6)   |
| `toggleBulletList()`       | Toggle bullet list     |
| `toggleOrderedList()`      | Toggle numbered list   |
| `toggleTaskList()`         | Toggle checkbox list   |
| `toggleCodeBlock()`        | Toggle code block      |
| `toggleBlockquote()`       | Toggle blockquote      |
| `setHorizontalRule()`      | Insert horizontal rule |

### Command Testing (Dry Run)

```tsx
// Check if command can execute
const canBold = editor.can().toggleBold()
```

---

## Content Export

```tsx
const html = editor.getHTML()
const json = editor.getJSON()
const text = editor.getText()
```

---

## Active State Check

```tsx
// Check if mark/node is active at cursor
editor.isActive('bold')
editor.isActive('heading', { level: 1 })
editor.isActive('link')
```

---

## Extensions Used in Maek Note

### StarterKit

Bundle of common extensions:

```tsx
import StarterKit from '@tiptap/starter-kit'

StarterKit.configure({
  heading: { levels: [1, 2, 3] },
  codeBlock: false, // Using CodeBlockLowlight instead
  dropcursor: false // Disabled for custom behavior
})
```

**Includes**: Document, Paragraph, Text, Bold, Italic, Strike, Code, Heading, BulletList, OrderedList, ListItem, Blockquote, HardBreak, HorizontalRule, History, etc.

### Placeholder

```tsx
import Placeholder from '@tiptap/extension-placeholder'

Placeholder.configure({
  placeholder: "Type '/' for commands..."
})
```

### Markdown

```tsx
import { Markdown } from 'tiptap-markdown'

Markdown.configure({
  html: false,
  transformPastedText: true
})

// Get markdown from storage
const markdown = editor.storage.markdown?.getMarkdown?.()
```

### Task List

```tsx
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'

TaskList,
TaskItem.configure({
  nested: true,  // Allow nested tasks
}),
```

### Table

```tsx
import Table from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import TableHeader from '@tiptap/extension-table-header'
import TableCell from '@tiptap/extension-table-cell'
```

Table commands:

- `insertTable({ rows, cols })`
- `addRowAfter()` / `addRowBefore()`
- `addColumnAfter()` / `addColumnBefore()`
- `deleteRow()` / `deleteColumn()`
- `deleteTable()`

### Code Block with Syntax Highlighting

```tsx
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight'
import { common, createLowlight } from 'lowlight'

const lowlight = createLowlight(common)

CodeBlockLowlight.configure({
  lowlight,
  defaultLanguage: 'plaintext',
  HTMLAttributes: { class: 'tiptap-code-block' }
})
```

### Link

```tsx
import Link from '@tiptap/extension-link'

Link.configure({
  openOnClick: false,
  autolink: true,
  linkOnPaste: true,
  HTMLAttributes: {
    class: 'maek-link',
    rel: 'noopener noreferrer',
    target: null
  }
})
```

---

## Custom Extensions

### Extension Types

| Type      | Purpose                                              |
| --------- | ---------------------------------------------------- |
| Node      | Block or inline content (paragraph, heading, image)  |
| Mark      | Text formatting (bold, link, highlight)              |
| Extension | Functionality without content (history, placeholder) |

### Basic Extension Structure

```tsx
import { Extension } from '@tiptap/core'

const MyExtension = Extension.create({
  name: 'myExtension',

  addKeyboardShortcuts() {
    return {
      'Mod-k': () => this.editor.commands.toggleLink()
    }
  },

  addInputRules() {
    return [
      /* ... */
    ]
  }
})
```

### Custom Node

```tsx
import { Node } from '@tiptap/core'

const CustomNode = Node.create({
  name: 'customNode',
  group: 'block',
  content: 'inline*',

  parseHTML() {
    return [{ tag: 'div.custom' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', { class: 'custom', ...HTMLAttributes }, 0]
  }
})
```

---

## Suggestion Plugin (Slash Commands)

Used for implementing slash command menus:

```tsx
import Suggestion from '@tiptap/suggestion'

const SlashCommand = Extension.create({
  addProseMirrorPlugins() {
    return [
      Suggestion({
        editor: this.editor,
        char: '/',
        command: ({ editor, range, props }) => {
          editor.chain().deleteRange(range).insertContent(props.content).run()
        },
        items: ({ query }) => {
          return commands.filter((item) => item.title.toLowerCase().includes(query.toLowerCase()))
        },
        render: () => {
          // Return popup render functions
        }
      })
    ]
  }
})
```

---

## Related Files

| File                                                                                                 | Purpose                 |
| ---------------------------------------------------------------------------------------------------- | ----------------------- |
| [EditorPane.tsx](../../src/renderer/features/editor/components/EditorPane.tsx)                       | Main editor component   |
| [extensions/index.ts](../../src/renderer/features/editor/extensions/index.ts)                        | Extension configuration |
| [BubbleToolbar.tsx](../../src/renderer/features/editor/components/bubble-toolbar/BubbleToolbar.tsx)  | Selection toolbar       |
| [LinkHoverMenu.tsx](../../src/renderer/features/editor/components/link-hover-menu/LinkHoverMenu.tsx) | Link hover popup        |
| [SlashCommand.ts](../../src/renderer/features/editor/extensions/slash-command/slashCommand.ts)       | Slash command extension |
| [MaekTable.ts](../../src/renderer/features/editor/extensions/table/MaekTable.ts)                     | Custom table extension  |
