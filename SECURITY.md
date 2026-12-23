# Security

## Report a vulnerability

Report it privately through
[GitHub's report form](https://github.com/maeknote/maeknote/security/advisories/new). If you cannot use
the form, write to [maeknote@gmail.com](mailto:maeknote@gmail.com). Please do not open a public issue.

Describe what an attacker can do, and include the steps or a file that shows it. One person maintains the
project, so there is no promised response time.

Only the latest release gets security fixes.

## What Maek Note protects

Maek Note opens folders whose contents may come from an agent, from a download, or from someone else. A
file in such a folder must not be able to do more than its kind of file is allowed to do.

| Boundary                        | What holds                                                                                                                                                                                                |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Files outside your folders      | The interface can ask for a path, but the main process decides. It allows the folders and files that you selected yourself. See [Renderer file authority](./docs/design-docs/renderer-file-authority.md). |
| `.maek/` and the app's own data | Neither HTML pages nor the general file functions can read or change them.                                                                                                                                |
| Other people's changes          | A save fails if the file changed since it was read.                                                                                                                                                       |
| Programs                        | Before a file that can run code is handed to the system, the app asks.                                                                                                                                    |

### HTML pages

An `.html` file runs its scripts when you open it in a tab. Each page has its own origin and a sandbox.

A page can always:

- load any file of the open folder if it knows the path. That includes hidden files such as `.env`. It
  excludes only `.maek/` and page manifests. A page with a manifest can load only the files below its
  `assetsRoot`;
- ask the app to open a file of the folder in a tab;
- ask to open a web address in your browser. The app shows you the address first, unless you turned this
  question off;
- offer a download. You choose where the file goes.

A page can do this only after you select **Allow** for that page:

- change files in its own folder and in the folders below it. The file must be HTML, JSON, CSV, TSV,
  Markdown, plain text, or YAML. A page with a manifest is the exception: it saves the files that its
  manifest lists without a question;
- find out which notes the folder has, with their properties and links.

A page cannot use Node or Electron, load anything from the network, read other pages' storage, or leave
the folder through `..` or a symbolic link.

Opening a web address is the one way in which a page can send data out, and the data is then part of the
address. Read the address before you select **Open**, and keep the question switched on if you open pages
that you did not make.

[HTML preview](./docs/features/html-preview.md) describes the rules in detail.

## What is not covered

- Other programs that run under your user account, and that includes coding agents. They have your rights
  and can change the files and the app's settings directly.
- Damage that a page does to files after you allowed it to change them.
- Vulnerabilities in Chromium or Electron themselves. Report them to those projects. If the app uses a
  version with a known hole, that is a valid report here.

## Dependencies

A release needs a clean `npm audit --omit=dev`, which covers everything that ships in the app.

The full `npm audit` also covers the tools that check and package the code. Findings there can stay open
until a compatible update exists. At the moment they are all in `electron-builder` and the packages it
uses, such as `tar`, `minimatch`, and `semver`. These tools run only on a developer's computer or in CI,
and only on the files of this repository and its lockfile. None of their code is in the app.
