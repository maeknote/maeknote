---
name: maek-slides
description: Make slide decks in a Maek Note workspace. A deck is a Markdown note with slides separated by ---; the skill installs an editor page next to it with the app's editor on the left and a live slide preview on the right. Also converts notes into decks and exports to PDF.
metadata:
  maek-page-api: "1"
  skill-version: "1.1.0"
  display-name: "Slides"
  request-starter: "Use the /maek-slides skill to"
  request-hint: "create: a 6-slide project update for the Q4 launch"
  command-create: "New deck from a template or from your description, with its editor page"
  command-create-ask: "Use the /maek-slides skill to create:"
  command-convert: "Turn an existing note into a deck and add its editor page"
  command-convert-ask: "Use the /maek-slides skill to convert:"
  command-export: "Export a deck to PDF or standalone HTML"
  command-export-ask: "Use the /maek-slides skill to export:"
---

# Maek Slides

A deck is two files side by side, plus the kit, once per folder:

```
Talks/
  Q4 review.md            the deck: Markdown, slides separated by ---  (the source of truth)
  Q4 review.slides.html   the editor page for it (copy of templates/deck.html)
  slides-kit/             copy of this skill's kit/ folder
```

Opening the `.slides.html` page in Maek Note shows:
- **Left:** the app's editor.
- **Right:** a live slide preview.
- **Toolbar:** + Slide, Duplicate, ↑ ↓, Delete, Print and Present.
- **Shortcuts:** ⌘↵ adds a slide; ⌥⌘↑/↓ move it.

The page saves the `.md` itself. The first save asks the user once.

## create

1. Pick the folder: the one the user names, or a `Slides/` folder at the workspace root.
2. Copy `kit/` to `<folder>/slides-kit/`, but only if that folder is missing or its `VERSION` is older than this skill's `kit/VERSION`. Never edit files in `slides-kit/`.
3. Write the deck `<folder>/<Title>.md`:
   - From a template in `templates/decks/` (`blank`, `talk`, `project-update`, `pitch`), or written from the request.
   - Keep the frontmatter `marp: true`, `title:` and `paginate: true`.
4. Copy `templates/deck.html` to `<folder>/<Title>.slides.html`. Set `<title>`, and set `source` to the deck's file name (relative to the page; the page can only save in its own folder or below).
5. Tell the user to open the `.slides.html` file.

## convert

Turn an existing note into a deck:
- Keep its frontmatter and add `marp: true` and `paginate: true`.
- Split the body into slides with `---`. Usually there is one slide per `##` section. A title slide comes first.
- Shorten long paragraphs to bullets.

Then do steps 2 and 4 of create next to it. Ask before rewriting a note in place; offer to write `<Title> (slides).md` instead.

## export

- **PDF:** in the page, Print → Save as PDF (one slide per page).
- **From a shell:** when Node is available, `npx @marp-team/marp-cli "<deck>.md" --pdf` (or `--html`). Marp CLI needs Chrome or Chromium for PDF.
- The file is Marp-compatible, so Marp's own themes apply there. The page preview uses its simpler theme.

## Deck rules

- Slides are separated by a line containing only `---`, with a blank line before and after.
- A slide that has only headings and at most one paragraph is shown as a centered title slide. No directives are needed.
- Supported in the preview: headings, paragraphs, lists, task lists, tables, images next to the deck (`![alt](./image.png)`), code, quotes, links.
- Embed MP4, M4V, MOV, WebM, or MKV alongside the deck with `![Demo](./clip.mp4)` to play the clip in the slides page.
- Images and clips on one line make a media row (`p.maek-media-row`). Put a blank line between standalone embeds to give each its own paragraph. Custom `renderSlide` layouts should handle both structures.
- HTML comments are kept: Marp directives (`<!-- _class: lead -->`) and speaker notes. The page preview does not apply directives.
- Frontmatter the preview reads: `title`, `paginate: true` (page numbers), `size: 4:3` (default 16:9).

## Changing the look

Edit only the page (`*.slides.html`), never the kit. See `reference.md`:
- CSS variables (`--slide-bg`, `--slide-fg`, `--slide-accent`, `--slide-font`, `--slide-heading-font`, `--slide-padding`)
- rules on `.ms-slide …`
- `mount` options (`layout`, `renderSlide`, `toolbar`)

Example: "dark theme" → set `--slide-bg: #111; --slide-fg: #eee` in the page's `<style>`.

## Verify

Open the page in Maek Note and check these:
- The preview matches the deck.
- Typing changes the preview.
- + Slide adds a separator in the `.md`.

If you cannot run the app, say so; do not claim the page was tested.
