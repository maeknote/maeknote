# Shared code

The main process, the preload script, and the interface all import from here. Nothing in this folder uses
Electron, Node, or React, so every function also runs in a web page or in a test.

[`types/`](./types/) and [`constants.ts`](./constants.ts) describe the messages between the processes. See
"IPC communication" in [AGENTS.md](../../AGENTS.md) before you add one.

These modules are useful outside the app as well:

| Module                                               | What it does                                                                                                   | Needs         | Test in `tests/unit/`  |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------- | ---------------------- |
| [`searchWords.ts`](./searchWords.ts)                 | Matches the words of a search in any order. Handles Korean text that macOS stores in separate letters.         | nothing       | `search-words`         |
| [`layoutTree.ts`](./layoutTree.ts)                   | A tree of split panes: insert, remove, move, swap, resize, and repair                                          | its own types | `layout-tree`          |
| [`csv.ts`](./csv.ts), [`csvCodec.ts`](./csvCodec.ts) | Finds the delimiter and the line ending of a CSV file, and writes the file back in the same style              | nothing       | `structured-data`      |
| [`frontmatter.ts`](./frontmatter.ts)                 | Splits a note into YAML and Markdown and joins them again. Changes single fields and leaves the rest as it is. | `yaml`        | `frontmatter-contract` |
| [`workspaceLinks.ts`](./workspaceLinks.ts)           | Turns relative links between files into paths and back                                                         | nothing       | `backlinks`            |

Some files here carry an MIT header because the slides kit uses them. The rest is under the license of the
app.
