# Maek HTML reference

Details for `SKILL.md`. Read this only when the default free page is not enough.

## Existing manifest pages

Keep the existing manifest and resource names. Manifest mode uses `page.resource(name)` instead of `page.json(path)` / `page.text(path)` / `page.create()`. `doc.value`, `doc.save()` and `page.saveAll()` work the same. Text resources return strings, JSON resources return parsed values.

If declared resources are needed, put `maek.page.json` beside the HTML (or use `<filename>.html.maek.json`):

```json
{
  "schemaVersion": 1,
  "id": "my-tool",
  "title": "My Tool",
  "entry": "index.html",
  "assetsRoot": ".",
  "resources": {
    "data": { "path": "data.json", "format": "json", "access": "read-write" }
  }
}
```

- `entry` must match the opened HTML. Resource paths are relative to the manifest folder, with no `..`.
- Every resource must already exist.
- Use `format: "text"` for CSV, Markdown and YAML.
- Resources default to read-only unless `access` is `read-write`.
- Manifest resources save without the free-page Allow / Deny prompt.

## Direct fetch (existing code)

- `GET _api/resources/<name>` (manifest) or `GET _api/files/<path>` (free). Keep the `ETag`.
- `PUT` the same URL with JSON `{ "baseVersion": etag, "content": ... }`.
- `POST _api/transaction` with `{ "writes": [{ "resource": name, "baseVersion": etag, "content": ... }] }` in manifest mode. Use `path` instead of `resource` in free mode. Check the response and keep the returned `versions`.
- Keep `_api/` relative. No leading `/`, no hardcoded mount, origin or port.
- Prefer the helper for new code.

## Limits

- 8 MiB per file.
- Blocked: `.maek`, manifests, `.maek-database.json`, ignored folders such as `node_modules`, symlinks, files outside the page folder (free mode).
- Writes check the version the page read; a changed file fails with HTTP 409 and the original is backed up first.
- When a page saves its own HTML file, its tab keeps running and shows a Reload banner.

## Errors

| Class | When |
|---|---|
| `MaekPage.Conflict` | The file changed on disk (409). `error.latest()` re-reads it |
| `MaekPage.PermissionDenied` | The user denied the save, or writes are not allowed |
| `MaekPage.OutOfScope` | The path is outside the folder the page can use |
| `MaekPage.UnsupportedFormat` | The file type cannot be edited by a page |
| `MaekPage.Error` | Anything else; has `status`, `code`, `reason` |
