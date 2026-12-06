# maek-slides reference

## mount(element, options)

```js
const app = await MaekSlides.mount(document.getElementById('deck'), {
  source: 'Deck.md',          // required; relative to the page
  template: 'talk',           // used only when source does not exist: blank | talk | project-update | pitch
  layout: 'split',            // 'split' | 'editor' | 'preview'
  placeholder: 'Write a slide…',
  toolbar: { print: false },  // hide buttons: add, duplicate, up, down, delete, print, present
  renderSlide: (html, index, meta) => html  // post-process one slide's HTML
})
app.markdown()      // the deck as it would be saved
await app.save()    // save now (autosave runs 0.6 s after typing)
app.present(0)      // start presenting from a slide
app.editor          // the Tiptap editor
```

`meta` is `{ title, paginate, width, height }` from the deck's frontmatter.

`MaekSlides.deck` exposes the slide operations for pages that build their own controls: `addSlide(editor)`, `duplicateSlide`, `moveSlide(editor, -1 | 1)`, `deleteSlide`, `splitSlides(body)` and `renderDeck(markdown)`.

## Theme variables

| Variable | Default | Used for |
|---|---|---|
| `--slide-bg` | `#ffffff` | slide background |
| `--slide-fg` | `#171717` | slide text |
| `--slide-muted` | `#6b7280` | subtitles, page numbers, quotes |
| `--slide-accent` | `#c04e3e` | title slide heading, links, quote bar |
| `--slide-font` | Inter, system-ui | body |
| `--slide-heading-font` | `var(--slide-font)` | headings |
| `--slide-padding` | `72px 88px` | slide padding |

Slides are 1280×720 (or 960×720 with `size: 4:3`) and scaled to fit. Base font size is 32px. Classes:
- `.ms-slide`: every slide.
- `.ms-title`: a title slide.
- `.ms-page`: the page number.

## Recipes

- **Footer on every slide:** `renderSlide: (html, i, meta) => html + '<footer class="foot">' + meta.title + '</footer>'` plus CSS for `.ms-slide .foot { position: absolute; left: 88px; bottom: 28px; font-size: 18px; color: var(--slide-muted) }`.
- **Big numbers:** `.ms-slide h1:only-child { font-size: 4em }`.
- **Two columns on a slide:**
  - In `renderSlide`, wrap `<ul>` lists in `<div class="cols">` when `html.includes('<!-- cols -->')`.
  - CSS: `.cols { columns: 2 }`.
- **Media layout:** `![A](./a.png) ![B](./b.png)` renders as `p.maek-media-row` with both images. Put each embed on a separate line with a blank line between them to get separate paragraphs. A layout that collects all media on a slide should query the slide for both `img` and `video` across its paragraphs.
- **Video:** use `![Demo](./clip.mp4)` for a native player. The page supports local MP4, M4V, MOV, WebM, and MKV, subject to the available codecs.
- **Preview only, for a kiosk:** `layout: 'preview'`.

## Updating the kit

The kit is generated. Replace `slides-kit/` with this skill's `kit/` when its `VERSION` is newer; a page keeps working because `mount` options only grow.
