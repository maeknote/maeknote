# Tests

```bash
npm test                                       # every unit test, about a minute
node --test tests/unit/backlinks.test.mjs      # one file
npm run test:ui                                # build the app, then every window test
npm run test:ui -- kanban-drop pane-drag       # only these
npm run test:ui -- --no-build split-resize     # reuse the current out/ build
```

| Folder      | What it holds                                                                                                                                                                                  |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `unit/`     | `node:test` files. Most run in plain Node; the ones that need a DOM (Tiptap, the slides kit, video controls) open a hidden Electron window themselves.                                         |
| `ui/`       | Standalone scripts that drive a real Electron window with real input. `run.mjs` runs them one at a time.                                                                                       |
| `lib/`      | `loadTs.mjs` bundles a TypeScript module into the test process. `builtApp.mjs` starts the build in `out/` with its own workspace and profile. The rest are Electron launchers and `until.mjs`. |
| `fixtures/` | Test entries that bundle several modules together, fakes for Electron and chokidar, and media files.                                                                                           |

## Writing one

- Load the real module with `loadTs('src/…')` and check what it does. Do not assert on source text.
- Every test makes its own temporary folder and Electron profile. Nothing may read or write a real
  workspace or the profile of an installed Maek Note.
- Wait for a condition, never for a fixed time. Machines running the suite in parallel are slow.
- UI tests that need the mouse send it through CDP (`Input.dispatchMouseEvent`), because
  `webContents.sendInputEvent` skips HTML page frames.

## On Linux

Without a display, start the commands with `xvfb-run -a`. Linux does not draw hidden windows, so some of the
window tests show theirs. The `pdf-assets` test needs a font with Korean characters, such as the package
`fonts-noto-cjk`.
