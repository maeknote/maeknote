# Maek Note skills

Skills that teach a coding agent to work with a [Maek Note](https://github.com/maeknote/maeknote) folder.
Your agent makes a page, a database, or slides out of your Markdown files, and you see and edit the result in
the app.

| Skill                                      | What your agent can make with it                                        |
| ------------------------------------------ | ----------------------------------------------------------------------- |
| [`maek-html`](./skills/maek-html/)         | HTML tools that save to your folder, such as a habit tracker            |
| [`maek-database`](./skills/maek-database/) | Databases from the notes you already have, with their columns and views |
| [`maek-dataview`](./skills/maek-dataview/) | Pages that find and list notes by their properties                      |
| [`maek-graph`](./skills/maek-graph/)       | A graph of your notes and the links between them                        |
| [`maek-slides`](./skills/maek-slides/)     | Slide decks that are written as a Markdown note                         |

## Install

With the app, open **Settings → Skills** and select your agents. The app also tells you when a skill has an
update.

Without the app's installer, use the [`skills`](https://github.com/vercel-labs/skills) command. It asks which
skills you want and which agents get them:

```sh
npx skills add maeknote/maek-skills
```

You can also copy the folders in [`skills/`](./skills/) into your agent's skills folder. For Claude Code that
is `~/.claude/skills/`. Codex, Cursor, and GitHub Copilot read `~/.agents/skills/`.

Then ask your agent:

> Use the /maek-html skill to build the following: a habit tracker with a weekly view

## Good to know

- The pages need Maek Note to save files and to read your notes. In a normal browser they cannot.
- The files here are copied from
  [`resources/agent-skills/`](https://github.com/maeknote/maeknote/tree/main/resources/agent-skills) in the
  repository of the app. Please report problems and propose changes there.

## License

[MIT](./LICENSE)
