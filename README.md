<div align="center">

<img src="docs/images/icon.svg" width="80" height="80" alt="">

# Maek Note

**Local Markdown notes for you and your AI agent.**

You work on your notes in the app. Your agent works on them from the terminal.<br>
Both of you use the same Markdown files, in a folder on your Mac.

[**Download for Mac**](https://github.com/maeknote/maeknote-release/releases/latest/download/maeknote.dmg) &nbsp;·&nbsp;
[Website](https://maeknote.com) &nbsp;·&nbsp;
[Agent skills](#agent-skills) &nbsp;·&nbsp;
[Build from source](#build-from-source) &nbsp;·&nbsp;
[Contribute](./CONTRIBUTING.md)

[![CI](https://github.com/maeknote/maeknote/actions/workflows/ci.yml/badge.svg)](https://github.com/maeknote/maeknote/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/maeknote/maeknote-release?label=release&color=c04e3e)](https://github.com/maeknote/maeknote-release/releases/latest)
[![License: AGPL-3.0-or-later](https://img.shields.io/badge/license-AGPL--3.0--or--later-5a5a56)](./LICENSE)

</div>

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.webp">
  <img src="docs/images/hero-light.webp" alt="A Maek Note window with a file tree, a weekly note, and a habit tracker page side by side">
</picture>

## Two editors, one folder

Maek Note watches the folder that you opened. When an agent, a script, or another editor changes a
file, the note or the board on your screen follows. It also works the other way around: the tools that
you use in the app save plain files, and your agent can read them.

![An agent sets the status of a note to Done, and its card moves on the open board. Then a click in a habit tracker page adds a date to a JSON file.](docs/images/demo.gif)

If a note changes on disk while you have unsaved edits in it, the app stops saving and asks. You can
reload the note, save your version as a copy, or overwrite the file.

## Install

1. Download [maeknote.dmg](https://github.com/maeknote/maeknote-release/releases/latest/download/maeknote.dmg).
   It needs macOS 13 or later on Apple silicon.
2. Open the file and drag Maek Note to **Applications**.
3. Start the app and choose a folder. A folder that already has Markdown notes in it works as it is.

The app updates itself. It has no account and no telemetry, and it goes online only to look for a new
version.

Official builds exist only for the Mac. The code also builds on Linux and passes its tests there, but
nobody has used the app on Linux for daily work. Windows is untested.

## Why it exists

Coding agents work best in a folder of plain files. People need a window onto that folder, where they
can read what the agent wrote, correct it by hand, and look at a hundred notes as one table.

That window needs few features of its own. If you want a habit tracker or a reading dashboard, your
agent can build one as an HTML page that fits your folder. Maek Note gives the page a place to run and
a safe way to save. The app itself stays small. It looks after the files, the links, the index, and the
page API, and a new kind of view comes as a [skill](#agent-skills).

The name comes from 맥락 (_maengnak_), the Korean word for context.

## What it does

**Edits Markdown.** Type Markdown, or press <kbd>/</kbd> for tables, tasks, code, math, images, and
video. Notes are saved as plain Markdown files.

**Keeps links working.** When you rename or move a note in the app, the links to it are updated. Every
note lists the notes that link to it.

**Shows a folder as a database.** Each row is a note, and each column is a property in the note's
frontmatter. The views are table, board, calendar, and timeline.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/table-dark.webp">
    <img src="docs/images/table-light.webp" width="49%" alt="A folder of project notes as a table with status, area, due date, and period">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/timeline-dark.webp">
    <img src="docs/images/timeline-light.webp" width="49%" alt="The same folder as a timeline">
  </picture>
</p>

**Runs HTML tools that save.** A page in your folder can read and write the files next to it, after you
allow it. Every save checks that nobody changed the file in the meantime.
[How pages work](./docs/features/html-preview.md)

**Opens the other files too.** PDF, Word, Excel, PowerPoint, images, video, and code open in tabs, next
to your notes or in a split. You can edit CSV files.

## Agent skills

Maek Note comes with five skills. A skill is a folder of instructions and templates that teaches a
coding agent how to make something for the app.

| Skill                                                      | What your agent can make with it                                        |
| ---------------------------------------------------------- | ----------------------------------------------------------------------- |
| [`maek-html`](./resources/agent-skills/maek-html/)         | HTML tools that save to your folder, such as a habit tracker            |
| [`maek-database`](./resources/agent-skills/maek-database/) | Databases from the notes you already have, with their columns and views |
| [`maek-dataview`](./resources/agent-skills/maek-dataview/) | Pages that find and list notes by their properties                      |
| [`maek-graph`](./resources/agent-skills/maek-graph/)       | A graph of your notes and the links between them                        |
| [`maek-slides`](./resources/agent-skills/maek-slides/)     | Slide decks that are written as a Markdown note                         |

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/graph-dark.webp">
    <img src="docs/images/graph-light.webp" width="49%" alt="A graph page made with maek-graph: 30 notes and the links between them">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/slides-dark.webp">
    <img src="docs/images/slides-light.webp" width="49%" alt="A slide deck made with maek-slides: the note on the left, the slides on the right">
  </picture>
</p>

To install a skill, open **Settings → Skills** and select the agents that you use: Claude Code, Codex,
Cursor, GitHub Copilot, Antigravity, or OpenCode. Then ask your agent for something:

> Use the /maek-html skill to build the following: a habit tracker with a weekly view

The skills are under the MIT license, so you can also reuse them in your own tools.

## Build from source

You need Node 24.18 or newer. An older Node, from 22.12 on, also needs Python and a C++ compiler.

```bash
git clone https://github.com/maeknote/maeknote.git
cd maeknote
npm install
npm run dev         # starts the app and reloads it when you change the code
npm run build:mac   # makes an unsigned app in dist/
```

An app that you build yourself never contacts the update server.
[ARCHITECTURE.md](./ARCHITECTURE.md) explains how the code is organized, and [AGENTS.md](./AGENTS.md) is
the map for coding agents.

## Contributing

One person maintains Maek Note. Bug reports and proposals are welcome as
[issues](https://github.com/maeknote/maeknote/issues), but an answer can take a while. Before you write
code, read [CONTRIBUTING.md](./CONTRIBUTING.md): pull requests need an issue that was agreed on first.

Please report security problems privately, as [SECURITY.md](./SECURITY.md) describes.

## License

Copyright (C) 2025-2026 Yoonchul Yi

Maek Note is licensed under [AGPL-3.0-or-later](./LICENSE), except for these parts, which are
licensed under MIT so that other tools can reuse them:

- [`resources/agent-skills/`](./resources/agent-skills/): agent skills and the page API typings
- [`src/slides-kit/`](./src/slides-kit/): the slides editor kit
- Files marked `SPDX-License-Identifier: MIT`: the code the slides kit shares with the app, and
  the page API helper

Third-party code keeps its own license.

Notes, pages, skills, and other files you create with Maek Note are yours. Using the page API does
not place them under the AGPL.

These licenses do not cover the Maek Note name and logo. Please use a different name and logo for
modified versions.
