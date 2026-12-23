# Agent skills

Each folder here is one skill: instructions, templates, and scripts that teach a coding agent to work with a
Maek Note folder. The app ships these skills and installs them from **Settings → Skills**.

| Skill                               | What an agent can make with it                     |
| ----------------------------------- | -------------------------------------------------- |
| [`maek-html`](./maek-html/)         | HTML tools that save to the user's folder          |
| [`maek-database`](./maek-database/) | Databases from a folder of notes                   |
| [`maek-dataview`](./maek-dataview/) | Pages that find and list notes by their properties |
| [`maek-graph`](./maek-graph/)       | A graph of the notes and the links between them    |
| [`maek-slides`](./maek-slides/)     | Slide decks that are written as a Markdown note    |

All of them are under the MIT license.

## What is in a skill

- `SKILL.md`: what the skill is for, and the steps. The agent reads this file first.
- `page.d.ts`: the exact types of the page API, in the skills that build pages.
- `templates/`: files that the agent copies into the user's folder and then changes.

## Change a skill

1. To try your changes in your own agent, run `npm run skills:link`. It links these folders into
   `~/.claude/skills` and `~/.agents/skills`, so an edit takes effect without an install.
2. Edit the skill. Three parts have a source elsewhere:
   - `page.d.ts` is the same file in every skill that has it. Change all copies. It must declare every public
     method of the script in `src/main/preview/customPages/pageHelper.ts`.
   - `maek-slides/kit/` is generated from `src/slides-kit/`. Run `npm run build:slides-kit` after a change there.
   - The display name and the example requests in **Settings → Skills** come from `metadata` in `SKILL.md`.
3. Raise `skill-version` in `SKILL.md`. The app shows this number to people who can update the skill.
4. Run `npm test`. It compares the copies of `page.d.ts` and checks the kit.

A new skill is a new folder with a `SKILL.md`. The `name` in its frontmatter must be the name of the folder.

The repository [maeknote/maek-skills](https://github.com/maeknote/maek-skills) is a copy of these folders for
people who do not use the app's installer. `npm run skills:export` writes it. Send changes here, not there.
