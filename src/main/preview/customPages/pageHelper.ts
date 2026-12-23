// SPDX-License-Identifier: MIT

// Body of `_api/page.js`, the authoring helper pages load with
// `<script src="_api/page.js"></script>`. Keep it identical to the web
// version's helper so a page behaves the same in both apps.

export const PAGE_HELPER_SCRIPT = String.raw`/* Maek page helper (apiVersion 1) */
(() => {
  'use strict'
  if (window.MaekPage) return

  const API_VERSION = 1
  const script = document.currentScript
  // Paths resolve against the folder before _api, as the server does.
  const apiBase = script && script.src
    ? new URL('./', script.src).href
    : new URL('_api/', location.href).href

  class MaekPageError extends Error {
    constructor(status, body) {
      super((body && body.message) || 'Request failed with status ' + status)
      this.name = 'MaekPageError'
      this.status = status
      this.code = (body && body.error) || 'internal'
      this.reason = body && body.reason
    }
  }
  class Conflict extends MaekPageError {
    constructor(status, body, doc) {
      super(status, body)
      this.name = 'Conflict'
      this.document = doc || null
    }
    /** Reads the current value from disk so the page can apply its change again. */
    latest() {
      if (!this.document) return Promise.reject(new Error('No document for this conflict'))
      return this.document.reload()
    }
  }
  class PermissionDenied extends MaekPageError { constructor(s, b) { super(s, b); this.name = 'PermissionDenied' } }
  class OutOfScope extends MaekPageError { constructor(s, b) { super(s, b); this.name = 'OutOfScope' } }
  class UnsupportedFormat extends MaekPageError { constructor(s, b) { super(s, b); this.name = 'UnsupportedFormat' } }

  async function errorFor(response, doc) {
    let body = null
    try { body = await response.json() } catch { body = null }
    const code = body && body.error
    if (response.status === 409 || code === 'conflict') return new Conflict(response.status, body, doc)
    if (code === 'permission_denied') return new PermissionDenied(response.status, body)
    if (code === 'out_of_scope') return new OutOfScope(response.status, body)
    if (code === 'unsupported_format') return new UnsupportedFormat(response.status, body)
    return new MaekPageError(response.status, body)
  }

  function encodePath(path) {
    return String(path).split('/').map(encodeURIComponent).join('/')
  }

  // The folder before _api, and the mount root (/_pages/<mount>/).
  const pageDir = new URL('../', apiBase).href
  const rootMatch = /^(.*?\/_pages\/[^/]+\/)/.exec(apiBase)
  const mountRoot = rootMatch ? rootMatch[1] : null

  /**
   * URL parsing folds "..", which would move the _api segment. Resolve the
   * path here and address it from the folder that still contains it.
   */
  function fileUrl(path) {
    const target = new URL(encodePath(path), pageDir).href
    if (target.startsWith(pageDir)) return pageDir + '_api/files/' + target.slice(pageDir.length)
    if (mountRoot && target.startsWith(mountRoot))
      return mountRoot + '_api/files/' + target.slice(mountRoot.length)
    throw new MaekPageError(400, { error: 'bad_request', message: path + ' is outside the workspace' })
  }

  function isJsonResponse(response) {
    return (response.headers.get('content-type') || '').includes('application/json')
  }

  class MaekDocument {
    constructor(page, target, value, version, json) {
      this.page = page
      /** { path } on a free page, { resource } on a manifest page. */
      this.target = target
      this.value = value
      this.version = version
      this.json = json
    }
    get path() { return this.target.path || null }
    get resource() { return this.target.resource || null }
    url() {
      return this.target.resource !== undefined
        ? apiBase + 'resources/' + encodeURIComponent(this.target.resource)
        : fileUrl(this.target.path)
    }
    content() { return this.json ? this.value : String(this.value) }
    async reload() {
      const response = await fetch(this.url(), { cache: 'no-store' })
      if (!response.ok) throw await errorFor(response, this)
      this.json = isJsonResponse(response)
      this.value = this.json ? await response.json() : await response.text()
      this.version = response.headers.get('etag')
      return this
    }
    save() {
      return this.page.run(async () => {
        const response = await fetch(this.url(), {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ baseVersion: this.version, content: this.content() })
        })
        if (!response.ok) throw await errorFor(response, this)
        const result = await response.json()
        this.version = Object.values(result.versions)[0]
        return this
      })
    }
  }

  class MaekPageClient {
    constructor(health) {
      this.mode = health.mode
      this.granted = health.granted
      this.readGranted = Boolean(health.readGranted)
      this.writable = health.writable
      this.pageId = health.pageId
      this.apiVersion = health.apiVersion
      this.listeners = { status: new Set(), activity: new Set() }
      this.active = true
      window.addEventListener('maek:preview-activity', (event) => {
        this.active = Boolean(event.detail && event.detail.active)
        for (const listener of this.listeners.activity) listener(this.active)
      })
    }
    on(type, listener) {
      const set = this.listeners[type]
      if (!set) throw new Error('Unknown event: ' + type)
      set.add(listener)
      return () => set.delete(listener)
    }
    /** Calls back with true while the page is visible in the app. */
    onActivity(listener) {
      const off = this.on('activity', listener)
      listener(this.active)
      return off
    }
    emitStatus(state, error) {
      for (const listener of this.listeners.status) listener({ state, error: error || null })
    }
    async run(task) {
      this.emitStatus('saving')
      try {
        const result = await task()
        this.emitStatus('saved')
        return result
      } catch (error) {
        this.emitStatus('error', error)
        throw error
      }
    }
    async open(target, expectJson) {
      const doc = new MaekDocument(this, target, null, null, expectJson)
      return doc.reload()
    }
    /** A JSON file by path (free pages). Resolves to { value, version, save() }. */
    json(path) { return this.open({ path }, true) }
    /** A text file by path (free pages): CSV, Markdown, HTML, YAML, text. */
    text(path) { return this.open({ path }, false) }
    /** A resource declared in the page manifest. */
    resource(name) { return this.open({ resource: name }, true) }
    /** Creates a file that must not exist yet. */
    create(path, content) {
      const json = typeof content !== 'string'
      const doc = new MaekDocument(this, { path }, content, null, json)
      return doc.save()
    }
    /**
     * Notes with YAML frontmatter across the workspace (or under query.from).
     * The first call asks the user once. Resolves to { notes, total, scanned, keys }.
     */
    async query(query) {
      const response = await fetch(apiBase + 'query', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(query || {})
      })
      if (!response.ok) throw await errorFor(response, null)
      const result = await response.json()
      this.readGranted = true
      return { notes: result.notes, total: result.total, scanned: result.scanned, keys: result.keys }
    }
    /**
     * One note's outgoing links and backlinks, from the app's link index.
     * Uses the same one-time read permission as query().
     */
    async links(path) {
      const response = await fetch(apiBase + 'links?path=' + encodeURIComponent(path))
      if (!response.ok) throw await errorFor(response, null)
      const result = await response.json()
      this.readGranted = true
      return { path: result.path, outgoing: result.outgoing, backlinks: result.backlinks }
    }
    /** Notes and the links between them (options.from: a folder). Resolves to { nodes, edges, total, truncated }. */
    async linkGraph(options) {
      const response = await fetch(apiBase + 'link-graph', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(options || {})
      })
      if (!response.ok) throw await errorFor(response, null)
      const result = await response.json()
      this.readGranted = true
      return { nodes: result.nodes, edges: result.edges, total: result.total, truncated: result.truncated }
    }
    /** Opens a workspace file in a Maek Note tab (mode: 'preview' or 'pin'). */
    async openNote(path, mode) {
      const response = await fetch(apiBase + 'open', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(mode ? { path, mode } : { path })
      })
      if (!response.ok) throw await errorFor(response, null)
    }
    /** Saves several documents together: all of them or none. */
    saveAll(docs) {
      return this.run(async () => {
        const writes = docs.map((doc) =>
          Object.assign(
            doc.target.resource !== undefined ? { resource: doc.target.resource } : { path: doc.target.path },
            { baseVersion: doc.version, content: doc.content() }
          )
        )
        const response = await fetch(apiBase + 'transaction', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ writes })
        })
        if (!response.ok) throw await errorFor(response, null)
        const result = await response.json()
        for (const doc of docs) {
          const key = doc.target.resource !== undefined ? doc.target.resource : doc.target.path
          doc.version = result.versions[key]
        }
        return docs
      })
    }
  }

  let connecting = null
  const MaekPage = {
    apiVersion: API_VERSION,
    connect() {
      if (!connecting) {
        connecting = fetch(apiBase + 'health', { cache: 'no-store' }).then(async (response) => {
          if (!response.ok) throw await errorFor(response, null)
          const health = await response.json()
          if (health.apiVersion > API_VERSION)
            console.warn('[MaekPage] The app uses a newer page API (' + health.apiVersion + ')')
          return new MaekPageClient(health)
        })
        connecting.catch(() => { connecting = null })
      }
      return connecting
    },
    Error: MaekPageError,
    Conflict,
    PermissionDenied,
    OutOfScope,
    UnsupportedFormat
  }
  Object.freeze(MaekPage)
  window.MaekPage = MaekPage
})()
`
