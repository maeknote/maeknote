# HTML Preview

Maek Note renders `.html` and `.htm` files as interactive workspace-scoped documents.

## Runtime Model

HTML files load directly in a sandboxed iframe from the app-owned `maek-preview://` protocol:

```txt
maek-preview://<workspace-token>/<path-inside-workspace>
```

The protocol is handled by the main process. Every request is normalized and checked with
`realpath` before the file is served, so `../` traversal and symlink escapes cannot read outside
the active workspace.

## Supported

- Inline scripts and styles
- Local workspace CSS and JavaScript
- Local module scripts
- Local images, SVG, fonts, media, JSON, CSV, PDF, and WASM assets
- `fetch("./data.json")` and other same-workspace fetches
- Web Workers loaded from workspace files
- Same-workspace HTML navigation
- Browser storage for the workspace preview origin

## Blocked

- `file://` direct access
- Files outside the active workspace
- Symlink escapes outside the active workspace
- External scripts, styles, images, fetches, websockets, and other remote subresources
- Electron and Node APIs

## External Links

HTTP, HTTPS, `mailto:`, and `tel:` navigations are not opened inside Maek Note. They are handed to
the operating system through Electron's `shell.openExternal`, so they open in the user's default
browser or app.

Remote subresources remain blocked. For example, this opens externally when clicked:

```html
<a href="https://example.com">Open site</a>
```

This is blocked as a remote subresource:

```html
<script src="https://cdn.example.com/chart.js"></script>
```

## Toolbar

HTML previews provide:

- Back / forward navigation for same-preview history
- Reload preview
- Open as Code
- Open in Default Browser

When opened as code, the same file is rendered by the text/code preview. The toolbar in that mode
allows switching back to the rendered HTML preview.

Rendered HTML sources are not cached by the preview-source hook, so reloads and preview nonce
invalidations always request a fresh `maek-preview://` URL from main.

## Fixture

The fixture suite lives at:

```txt
docs/references/html-preview-fixtures/index.html
```

It exercises local CSS, classic JavaScript, module JavaScript, fetch, workers, workspace navigation,
and blocked remote image loading.
