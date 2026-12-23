# File previews

One component for each format that opens in a tab. For Office files, reading the file and drawing it are
separate steps, so you can use the reading part without the interface.

## PowerPoint

`parsePptxDeck` turns the bytes of a `.pptx` file into plain objects: slides with shapes, text, pictures, and
tables, and with positions in percent of the slide.

```ts
import { parsePptxDeck } from './pptxParser'

const deck = await parsePptxDeck(await file.arrayBuffer())
console.log(deck.slides.length, deck.slides[0].title)
```

| File                                                   | What it does                                                                    |
| ------------------------------------------------------ | ------------------------------------------------------------------------------- |
| [`pptxParser.ts`](./pptxParser.ts)                     | Reads the slides and follows the styles that they take from layouts and masters |
| [`pptxModel.ts`](./pptxModel.ts)                       | Finds the position of a shape that has none of its own                          |
| [`pptxColor.ts`](./pptxColor.ts)                       | Computes theme colors with their tints and shades                               |
| [`pptxGeometry.ts`](./pptxGeometry.ts)                 | Draws preset shapes as SVG paths, and numbers lists                             |
| [`types.ts`](./types.ts)                               | The objects that the parser returns (`PptxDeckData`)                            |
| [`PptxFlatPreviewPane.tsx`](./PptxFlatPreviewPane.tsx) | Shows them                                                                      |

The parser needs `jszip` and the browser's `DOMParser`. It does not read charts, SmartArt, animations, or
speaker notes.

## Excel

A spreadsheet is read in a separate process with a time limit, because a small file can unpack to a very
large one. That code is in [`src/main/preview/xlsx/`](../../../../../main/preview/xlsx/):

| File                                            | What it does                                                           |
| ----------------------------------------------- | ---------------------------------------------------------------------- |
| `zipBudget.ts`                                  | Checks the real unpacked size before the file is read                  |
| `parseXlsxPreview.ts`                           | Reads one sheet into rows of text, with [SheetJS](https://sheetjs.com) |
| `supervisor.ts`                                 | Runs one file at a time and stops the process when it takes too long   |
| [`xlsxModel.ts`](./xlsxModel.ts) in this folder | Computes which cells are visible, and copies a selection as text       |
| [`XlsxPreviewPane.tsx`](./XlsxPreviewPane.tsx)  | Shows the sheet                                                        |

The limits are in [`src/shared/xlsxPreview.ts`](../../../../../shared/xlsxPreview.ts).
