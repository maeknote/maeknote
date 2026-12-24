# Contributing to Maek Note

One person maintains this project. These rules keep your work from being wasted.

## Open an issue first

- **You found a bug.** Open a [bug report](https://github.com/maeknote/maeknote/issues/new?template=bug_report.yml).
  Steps that reproduce the bug are worth more than anything else in it.
- **You want something to change.** Open a
  [proposal](https://github.com/maeknote/maeknote/issues/new?template=proposal.yml) and describe the
  problem before the solution.
- **You found a security problem.** Do not open an issue. Follow [SECURITY.md](./SECURITY.md).

Answers can take a while, and there is no promised response time.

## Send a pull request after the issue is agreed on

A pull request needs an issue in which the maintainer said that the change is wanted. A pull request
without one is closed, even when the code is good. Corrections of typing errors and broken links are the
exception.

Many ideas for new views do not need a change in the app. Build them as an HTML page or a skill. The app
owns the data, and views come from skills. [Core beliefs](./docs/design-docs/core-beliefs.md) explains
why.

You can use a coding agent. [AGENTS.md](./AGENTS.md) tells it how this repository works. Read and try
what it wrote before you send it, because you answer for the change.

### Sign the CLA

Before your first pull request is merged, you accept the [Contributor License Agreement](./CLA.md). You
keep your copyright. The maintainer gets the right to publish your contribution under other licenses too,
which keeps a commercial license possible.

## Set up the code

You need Node 24.18 or newer. CI uses the version in `.nvmrc`. An older Node, from 22.12 on, also needs
Python and a C++ compiler, because its npm ignores the `allowScripts` setting in `package.json`.

```bash
npm install
npm run dev
```

On Linux, `npm run dev` needs the usual Electron libraries. Without a display, put `xvfb-run -a` in front
of the test commands.

[ARCHITECTURE.md](./ARCHITECTURE.md) shows where things are. [docs/FRONTEND.md](./docs/FRONTEND.md) has
the conventions of the interface code.

## Check your change

```bash
npm run typecheck
npm run lint
npm run format
npm test
npm run test:ui -- <name>   # the window tests of the part that you changed
```

- A fix comes with a test that fails without it. [tests/README.md](./tests/README.md) explains how to
  write one.
- If the behavior of a feature changes, update its document in `docs/features/`.
- If you add a package that runs a script during the install, CI stops. Run
  `npm install-scripts deny <package>` when the app works without the script. If it does not, say so in the
  pull request.
- Interface text, comments, and commit messages are in English.
- Keep a pull request to one change. Commit messages follow
  [docs/COMMIT_CONVENTION.md](./docs/COMMIT_CONVENTION.md).

## Make your own version

You can publish a modified Maek Note under the AGPL. It needs a different name and logo.

1. In `brand.json`, replace every value. `updates` names the GitHub repository that your version gets its
   updates from.
2. In `package.json`, change `name`, and set `productName` to the same value as `name` in `brand.json`.
   The settings folder is named after `productName`, so your version and the official app keep separate
   settings.
3. Replace `build/icon.png` and `resources/icon.png`.
4. Run `npm run build:mac`, `npm run build:win`, or `npm run build:linux`. The result is unsigned and
   never looks for updates.

To sign your version and give it updates, package it with `electron-builder.release.cjs` and your own
certificate. [docs/RELEASE.md](./docs/RELEASE.md) shows how the official app does this.
