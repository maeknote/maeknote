# CSV spreadsheet editor

CSV files open in `features/spreadsheet/SpreadsheetEditor.tsx`. XLSX files open in a read-only grid (`features/editor/components/preview/XlsxPreviewPane.tsx`) that reuses the editor's pure selection coordinate math (via the `@/features/spreadsheet` barrel) for click/drag/Shift/arrow range selection and Cmd/Ctrl+C TSV copy, with bottom sheet tabs and a coordinate-preserving parse model. XLSX stays read-only — no editing, paste, or save.

## Document and save contracts

- `shared/csv.ts` defines the editing limits: 5 MiB UTF-8, 50,000 rows, 200 columns, 500,000 fields, 100,000 characters per cell.
- `shared/csvCodec.ts` scans CSV without type coercion. Comma, tab and semicolon delimiters, UTF-8 BOM, LF/CRLF, quoted line breaks, trailing empty fields, ragged records and blank records survive editing. Quote styling can become canonical after a real edit; unchanged documents are never rewritten.
- Invalid encoding, malformed quoting, mixed/unsupported record separators and exceeded limits open read-only. Oversized sources read at most 256,000 bytes for a partial preview. Read-only documents cannot enter the save path.
- `SheetSession` owns document text, draft input, composition state, selection, filters, history, calculation engine and scroll offsets across renderer unmounts. Filters, header mode, frozen boundaries and column widths live in localStorage by absolute path, separately from CSV bytes.
- Every mutation builds a new document, validates shape and serialized bytes, then commits one history entry. Failed commands leave both source and destination untouched. History is capped at 100 entries and 20 MiB, including redo.
- `csv:write` requires the SHA-256 hash of the bytes originally opened or last successfully saved. Main validates CSV again, serializes writers by resolved file path, checks the baseline twice, then renames a temporary sibling over the file through the shared `writeFileSafely` (`src/main/fs/safeWrite.ts`), the same writer notes and database rows use. Symlinks remain links. Temporary siblings are excluded from workspace scans and watcher events.
- Save acknowledges only the captured content. Draft changes during an in-flight write stay dirty. Close and workspace/move/rename flushes keep saving until the latest draft is persisted; failure keeps the session open. A composing input blocks flush until composition ends. Autosave waits 1.5 seconds after input.
- Save failure exposes retry. A conflict keeps local input and offers explicit reload/discard through the shared confirmation dialog. Old preview buffers from another pane cannot replace a newer session. Successful saves invalidate the preview cache.

The baseline check and filesystem rename are distinct syscalls. A foreign writer can still race the final check; the implementation does not claim an OS transaction or locking against other applications.

## Editing

Use the formula bar or double-click a cell. Enter/Tab commits and navigates, Escape cancels cell input, and IME Enter does not commit composition. Cmd/Ctrl+S flushes and saves; Cmd/Ctrl+F opens search. Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z and Ctrl+Y operate on whole commands.

Shift extends ranges, Cmd/Ctrl adds ranges, and row/column headers and the All button select their corresponding coordinates. Selection mutations and statistics resolve distinct visible document cells; hidden rows are excluded. Blank display rows/columns become real fields only after nonempty input.

The Edit / Data menu provides insert/delete row/column, fill down/right, paste values, sort, multiple-value/contains filters with value search, trim selected spaces and remove selected blank/duplicate rows. Header rows are protected from sorting/cleanup. Sorting only permutes visible data rows; cleanup uses selected visible rows/cells. Structure changes preserve frozen boundaries and widths through undo/redo.

Copy uses quoted TSV plus an internal MIME token. Internal copy adjusts relative references; absolute references stay absolute. Cut keeps source cells until one validated paste commits source removal and destination together. Cut also moves dependent references. Paste values uses calculated results, including under a filter. A cut whose source revision changed is rejected.

Search and Replace all share the same target resolution, visibility, case and raw-formula options. Display mode searches editable plain text; select Raw formulas to search/replace formula source. Computed formula results are not replaced implicitly. Replacement text is literal, including `$&`.

## Calculation and references

The implementation uses an original, dependency-free interpreter rather than introducing HyperFormula's GPL/commercial dependency into this app. No `gpl-v3` license key or new formula-engine dependency is added. This is a bounded formula subset, not full Excel compatibility.

Supported: A1 references and rectangular ranges, `$` references, parentheses, unary signs, arithmetic `+ - * / ^`, numeric comparisons, `&`, strings, booleans, and `SUM`, `AVERAGE`, `MIN`, `MAX`, `COUNT`, `COUNTA`, `ABS`, `ROUND`, lazy `IF`. Unsupported functions display `#NAME?`. Cycles, invalid references, division by zero and calculation limits have explicit error values. Plain strings such as `00123` retain their original display and disk text.

One engine is reused for each session, reset after document commands or Recalculate, and disposed on close/discarded reload. Results never replace formula source on disk. Statistics deduplicate overlapping ranges and exclude strings with leading zeroes from numeric aggregates.

Insert/delete transforms both relative and absolute references and shrinks deleted range endpoints. Sort/cleanup preserve row identities. A move or permutation that would split a referenced rectangle into noncontiguous pieces is rejected atomically with an explanatory error. Reference transforms also enforce a shared work budget per command and reject excessive work before committing. Cross-sheet references, named ranges and full-column ranges are outside the interpreter's supported syntax.

## Validation

```bash
node --test scripts/structured-data.test.mjs
ELECTRON_RUN_AS_NODE=1 ./node_modules/.bin/electron --test scripts/database-structured.test.mjs
node scripts/structured-data-ui.mjs
npm run typecheck
npm run lint
npx electron-vite build
```

The UI script creates a hidden Electron window, temporary profile/workspace, real CSV/SQLite files and screenshots under the printed temporary directory. It exercises real React event handlers and IPC, with injected save/refresh failures and synthetic IME composition. It does not change the installed SQLite ABI or the user's workspace. Physical OS IME, real clipboard interoperability with other applications and the full workspace-window close flow still need manual checks after the upstream save/UI plans are integrated.
