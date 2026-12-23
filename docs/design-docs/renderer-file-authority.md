# Renderer file authority

The main process owns file permissions. A path supplied by a renderer, tab session, database row,
or workspace manifest is a request, not an approval.

## App document and IPC

Production UI loads from `maek-app://ui/index.html`. The protocol serves canonical files inside
the UI bundle and supplies explicit MIME types, including `.mjs` for the PDF worker. Development
trusts only the configured Vite entry document. The main window blocks foreign document navigation;
preload exposes only `window.api`, only in the trusted top frame. Generic Electron IPC and process
environment access are absent. Renderer `file://` requests are denied.

An isolated-preload Navigation API listener cancels foreign destinations before app scripts run.
This covers synchronous `about:blank` commits that bypass Electron's cancellable navigation events.
Main also checks frame navigation and redirects. The regression test attempts HTTP, file, data, Blob
and about documents, including a later renderer listener that tries to stop event propagation.
Normal app reload remains allowed.

Every product IPC handler uses `IpcSecurity.registrar`. Registration checks the actual registered
WebContents object, main frame, current document URL and document generation. A branded registrar
type prevents feature modules from accepting raw `ipcMain`. The security contract suite also scans
all registrations for missing policies and raw Electron registration bypasses.

Document reload, destruction and workspace changes invalidate pending work. Queue adapters recheck
at execution time; atomic note/CSV writers check again at mutation points. A successful workspace
context update may change its own generation, but does not validate older requests. Blocked navigation
attempts do not revoke the working workspace.

## Permission sources

| Source                                           | Access                                                                                              |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Native folder selection                          | Persisted workspace root; current window may activate it                                            |
| Initial workspace creation                       | Only a child of the default Desktop or a native selected parent; the resulting root is approved     |
| Existing install migration                       | Previously registered/last workspace roots, once, from app storage                                  |
| Native file selection or File-backed drop        | Window-bound read/import source; no external write authority                                        |
| Trusted native paste                             | Snapshot of actual clipboard file paths at the input event; public clipboard reads cannot add paths |
| Successful external preview                      | Persisted read permission for that exact canonical file; no parent permission                       |
| Renderer path string, fake File, synthetic paste | No new permission                                                                                   |

Device-local roots and exact file reads live in `userData/.maek/file-access.json`, atomically replaced
with restrictive file permissions. Source proofs are kept in main memory and cleared on workspace or
document changes. Native File proofs use a private isolated-preload channel; the synchronous public
`getFilePathForDrop` signature is preserved for existing callers. No public string-to-permission API exists.

Removing a workspace from the recent/registered list retains its previous native approval, matching
the existing behavior of keeping the current workspace usable. That list action is not permission revocation.

## Filesystem boundaries

Generic APIs allow writes only within the current root. Exact approved external files and native sources
are readable/importable, not writable. Canonical checks resolve existing ancestors for new paths and
check both source and destination for copy/import/move. Recursive copies inspect children too.
Image attachment destinations and undo restore destinations are checked at mutation points.
Deleting or moving a symlink itself checks its parent; operations that follow links check their targets.

Generic APIs cannot access `.maek`. Dedicated metadata APIs validate an approved root and fixed metadata
paths; database folder and row paths read from disk are validated too. The actual app profile and runtime
bundle paths stay protected even beneath a selected ancestor or alias. Workers inherit protected paths,
and scan/watch/index/HTML resource paths apply the same exclusion.

Ordinary external document opening remains available. Executable/script-like files require a native
Open/Cancel confirmation before OS delegation. Bundled agent skill installation remains a dedicated
fixed-path operation rather than granting general access to the home directory.

## Browser storage migration

Changing the UI origin moves localStorage. A one-time hidden exporter has no preload, Node access or IPC
authority, and may load only the old bundled `index.html`; its script and resource requests are blocked.
Only validated `csv-view:*` preferences are restored to the new origin. Permissions and unrelated storage
keys are never imported. Storage errors do not prevent preload exposure or editing.

## Limits and verification

A compromised trusted UI can still use approved data and bounded app features. Same-user malware,
engine exploits, and complete elimination of filesystem path replacement races are outside this boundary.

Run `node --test tests/unit/security-boundaries.test.mjs` and, after building, `npm run test:ui -- security-boundaries`.
The latter drives the real production UI, disk, IPC and native browser input in an isolated profile.
OS chooser responses, trashing the synthetic fixture and external application delegation are substituted;
the permission checker and workspace state are not mocked. `npm run test:ui -- page-grants` separately
verifies that permissions persist through three Electron processes.
