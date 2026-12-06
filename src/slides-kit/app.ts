// The slides editor page: Tiptap on the left, live slides on the right,
// saving the deck's Markdown through the Maek page API.

import { Editor, Extension } from '@tiptap/core'
import { composeMarkdownFile, splitMarkdownFile } from '../shared/frontmatter'
import {
  addSlide,
  currentSlide,
  deleteSlide,
  duplicateSlide,
  goToSlide,
  moveSlide,
  slideRanges
} from './deck'
import { isVideoEvent, slidesExtensions, videoControlEvents } from './extensions'
import { deckMeta, renderDeck, type DeckMeta } from './preview'
import { TEMPLATES, type TemplateName } from './templates'

type Action = 'add' | 'duplicate' | 'up' | 'down' | 'delete' | 'print' | 'present'

export interface MountOptions {
  /** The deck, relative to the page. Created from `template` when missing. */
  source: string
  template?: TemplateName
  /** 'split' (default), 'editor' or 'preview'. */
  layout?: 'split' | 'editor' | 'preview'
  /** Change a slide's HTML before it is shown (wrap it, add a footer…). */
  renderSlide?: (html: string, index: number, meta: DeckMeta) => string
  /** Hide toolbar buttons: `{ print: false }`. */
  toolbar?: Partial<Record<Action, boolean>>
  placeholder?: string
}

export interface SlidesApp {
  editor: Editor
  /** The deck's Markdown as it would be saved now. */
  markdown(): string
  save(): Promise<void>
  present(index?: number): void
  destroy(): void
}

interface PageDocument {
  value: string
  version: string | null
  save(): Promise<unknown>
  reload(): Promise<unknown>
}
interface PageClient {
  text(path: string): Promise<PageDocument>
  create(path: string, content: string): Promise<PageDocument>
  onActivity(listener: (active: boolean) => void): () => void
}
interface PageStatic {
  connect(): Promise<PageClient>
  Conflict: new (...args: never[]) => Error & { latest(): Promise<PageDocument> }
  PermissionDenied: new (...args: never[]) => Error
}

const SAVE_DELAY_MS = 600
const PREVIEW_DELAY_MS = 120
const SPLIT_KEY = 'maek-slides-split'

const BUTTONS: Array<[Action, string, string]> = [
  ['add', '+ Slide', 'Add a slide after this one (⌘↵)'],
  ['duplicate', 'Duplicate', 'Duplicate this slide'],
  ['up', '↑', 'Move this slide up (⌥⌘↑)'],
  ['down', '↓', 'Move this slide down (⌥⌘↓)'],
  ['delete', 'Delete', 'Delete this slide']
]

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

function pauseVideos(root: HTMLElement): void {
  root.querySelectorAll('video').forEach((video) => video.pause())
}

export async function mount(root: HTMLElement, options: MountOptions): Promise<SlidesApp> {
  const MaekPage = (window as unknown as { MaekPage?: PageStatic }).MaekPage
  const toolbar = {
    add: true,
    duplicate: true,
    up: true,
    down: true,
    delete: true,
    print: true,
    present: true,
    ...options.toolbar
  }

  // ------------------------------------------------------------------ DOM
  root.classList.add('ms-app', `ms-layout-${options.layout ?? 'split'}`)
  root.replaceChildren()
  const bar = element('header', 'ms-bar')
  const name = element('span', 'ms-name', fileName(options.source))
  const actions = element('div', 'ms-actions')
  const status = element('span', 'ms-status')
  status.setAttribute('role', 'status')
  const right = element('div', 'ms-actions')
  const buttons = new Map<Action, HTMLButtonElement>()
  const button = (action: Action, label: string, title: string, parent: HTMLElement): void => {
    if (!toolbar[action]) return
    const node = element('button', `ms-button ms-act-${action}`, label)
    node.type = 'button'
    node.title = title
    parent.append(node)
    buttons.set(action, node)
  }
  for (const [action, label, title] of BUTTONS) button(action, label, title, actions)
  button('print', 'Print', 'Print or save as PDF, one slide per page', right)
  button('present', '▶ Present', 'Present from this slide', right)
  bar.append(name, actions, element('span', 'ms-spacer'), status, right)

  const banner = element('div', 'ms-banner')
  banner.hidden = true
  const split = element('main', 'ms-split')
  const editorPane = element('section', 'ms-editor')
  const prose = element('div', 'ms-prose')
  editorPane.append(prose)
  const divider = element('div', 'ms-divider')
  const previewPane = element('section', 'ms-preview')
  const cards = element('div', 'ms-cards')
  previewPane.append(cards)
  split.append(editorPane, divider, previewPane)
  const overlay = element('div', 'ms-show')
  overlay.hidden = true
  const stage = element('div', 'ms-stage')
  const counter = element('div', 'ms-counter')
  overlay.append(stage, counter)
  const printArea = element('div', 'ms-print')
  root.append(bar, banner, split, overlay, printArea)

  const savedSplit = Number(localStorage.getItem(SPLIT_KEY))
  if (savedSplit > 0.15 && savedSplit < 0.85)
    split.style.setProperty('--ms-split', String(savedSplit))

  function showBanner(message: string, ...choices: Array<[string, () => void]>): void {
    banner.replaceChildren(element('span', '', message))
    for (const [label, run] of choices) {
      const choice = element('button', 'ms-button', label)
      choice.type = 'button'
      choice.onclick = () => {
        banner.hidden = true
        run()
      }
      banner.append(choice)
    }
    banner.hidden = false
  }

  // ------------------------------------------------------------------ load
  const page = MaekPage ? await MaekPage.connect() : null
  let doc: PageDocument | null = null
  let raw = TEMPLATES[options.template ?? 'blank']
  let exists = false
  if (!page) {
    showBanner('Open this page in Maek Note to edit and save the deck.')
  } else {
    try {
      doc = await page.text(options.source)
      raw = doc.value
      exists = true
    } catch (error) {
      if ((error as { status?: number }).status !== 404) {
        showBanner(`Could not open ${options.source}: ${(error as Error).message}`)
      }
    }
  }
  let parts = splitMarkdownFile(raw)

  // ------------------------------------------------------------------ editor
  const shortcuts = Extension.create({
    name: 'slideShortcuts',
    addKeyboardShortcuts() {
      return {
        'Mod-Enter': () => (addSlide(this.editor), true),
        'Mod-Alt-ArrowUp': () => (moveSlide(this.editor, -1), true),
        'Mod-Alt-ArrowDown': () => (moveSlide(this.editor, 1), true)
      }
    }
  })
  const editor = new Editor({
    element: prose,
    extensions: [...slidesExtensions(options.placeholder), shortcuts],
    content: parts.body,
    editorProps: {
      handleDOMEvents: videoControlEvents
    }
  })

  const body = (): string => {
    const storage = editor.storage as unknown as { markdown: { getMarkdown(): string } }
    const text = storage.markdown.getMarkdown()
    return text.endsWith('\n') ? text : `${text}\n`
  }
  const compose = (): string =>
    composeMarkdownFile(
      parts.frontmatterRaw,
      body(),
      parts.lineEnding,
      parts.bodySeparator,
      parts.bom
    )
  // Saving only when the text differs from what the editor first produced
  // keeps an opened but untouched deck byte for byte as it was.
  let baseline = compose()
  let savedRaw = exists ? raw : ''

  // ------------------------------------------------------------------ preview
  let meta = deckMeta(raw)
  let rendered: string[] = []
  let active = -1

  function slideHtml(html: string, index: number, title: boolean, total: number): string {
    const inner = options.renderSlide ? options.renderSlide(html, index, meta) : html
    const number = meta.paginate ? `<span class="ms-page">${index + 1}</span>` : ''
    const classes = `ms-slide${title ? ' ms-title' : ''}`
    return `<div class="${classes}" data-slide="${index + 1}" data-total="${total}">${inner}${number}</div>`
  }

  function renderPreview(): void {
    const text = compose()
    meta = deckMeta(text)
    root.style.setProperty('--ms-width', `${meta.width}px`)
    root.style.setProperty('--ms-height', `${meta.height}px`)
    const slides = renderDeck(text)
    const htmls = slides.map((slide, index) =>
      slideHtml(slide.html, index, slide.title, slides.length)
    )
    while (cards.children.length > slides.length) cards.lastElementChild?.remove()
    htmls.forEach((html, index) => {
      let card = cards.children[index] as HTMLElement | undefined
      if (!card) {
        card = element('div', 'ms-card')
        card.dataset.index = String(index)
        card.append(element('div', 'ms-frame'), element('span', 'ms-number', String(index + 1)))
        cards.append(card)
      }
      if (rendered[index] !== html && card.firstElementChild instanceof HTMLElement) {
        pauseVideos(card.firstElementChild)
        card.firstElementChild.innerHTML = html
      }
    })
    rendered = htmls
    highlight()
    scaleCards()
  }

  function highlight(): void {
    const index = currentSlide(editor)
    if (index === active && cards.children[index]?.classList.contains('ms-current')) return
    active = index
    ;[...cards.children].forEach((card, i) => card.classList.toggle('ms-current', i === index))
    const card = cards.children[index] as HTMLElement | undefined
    if (card) {
      const box = card.getBoundingClientRect()
      const view = previewPane.getBoundingClientRect()
      if (box.top < view.top || box.bottom > view.bottom) card.scrollIntoView({ block: 'nearest' })
    }
  }

  function scaleCards(): void {
    const style = getComputedStyle(cards)
    const width = cards.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
    if (width > 0) root.style.setProperty('--ms-scale', String(width / meta.width))
  }
  let scaleFrame = 0
  const cardResizeObserver = new ResizeObserver(() => {
    if (scaleFrame) return
    // Scaling a card also changes the height of its container.
    scaleFrame = requestAnimationFrame(() => {
      scaleFrame = 0
      scaleCards()
    })
  })
  cardResizeObserver.observe(cards)

  cards.addEventListener('click', (event) => {
    if (isVideoEvent(event)) return
    const card = (event.target as HTMLElement).closest<HTMLElement>('.ms-card')
    if (card) goToSlide(editor, Number(card.dataset.index))
  })

  // ------------------------------------------------------------------ saving
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  let previewTimer: ReturnType<typeof setTimeout> | null = null
  let saving: Promise<void> | null = null

  function setStatus(text: string): void {
    status.textContent = text
  }

  async function save(): Promise<void> {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = null
    if (!page) return
    if (saving) await saving
    const text = compose()
    if (text === savedRaw || (text === baseline && exists)) return setStatus(exists ? 'Saved' : '')
    setStatus('Saving…')
    saving = (async () => {
      try {
        if (!doc) {
          doc = await page.create(options.source, text)
          exists = true
        } else {
          doc.value = text
          await doc.save()
        }
        savedRaw = text
        baseline = text
        setStatus('Saved')
      } catch (error) {
        if (MaekPage && error instanceof MaekPage.Conflict) {
          setStatus('Not saved')
          const conflict = error
          showBanner(
            `${fileName(options.source)} changed outside this page.`,
            ['Load the file', () => void reloadFromDisk(true)],
            [
              'Keep my version',
              async () => {
                doc = await conflict.latest()
                doc.value = compose()
                await doc.save()
                savedRaw = doc.value
                setStatus('Saved')
              }
            ]
          )
        } else if (MaekPage && error instanceof MaekPage.PermissionDenied) {
          setStatus('Not saved')
          showBanner(
            'This page was not allowed to save. Reopen it and choose Allow to save the deck.'
          )
        } else {
          setStatus('Not saved')
          showBanner(`Could not save: ${(error as Error).message}`)
        }
      } finally {
        saving = null
      }
    })()
    await saving
  }

  async function reloadFromDisk(force = false): Promise<void> {
    if (!doc) return
    const dirty = compose() !== baseline
    if (dirty && !force) return
    await doc.reload()
    if (doc.value === savedRaw && !force) return
    raw = doc.value
    savedRaw = raw
    parts = splitMarkdownFile(raw)
    editor.commands.setContent(parts.body, { emitUpdate: false })
    baseline = compose()
    renderPreview()
    setStatus('Saved')
  }

  editor.on('update', () => {
    setStatus('Edited')
    if (previewTimer) clearTimeout(previewTimer)
    previewTimer = setTimeout(renderPreview, PREVIEW_DELAY_MS)
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => void save(), SAVE_DELAY_MS)
  })
  editor.on('selectionUpdate', highlight)
  window.addEventListener('beforeunload', () => void save())
  // The deck may change in the app or another tool while the page is hidden.
  page?.onActivity((visible) => {
    if (visible) void reloadFromDisk().catch(() => undefined)
    else {
      pauseVideos(root)
      void save()
    }
  })

  // ------------------------------------------------------------------ toolbar
  const run: Record<Action, () => void> = {
    add: () => addSlide(editor),
    duplicate: () => duplicateSlide(editor),
    up: () => moveSlide(editor, -1),
    down: () => moveSlide(editor, 1),
    delete: () => deleteSlide(editor),
    print: () => print(),
    present: () => present(currentSlide(editor))
  }
  for (const [action, node] of buttons) node.addEventListener('click', run[action])

  divider.addEventListener('pointerdown', (event) => {
    divider.setPointerCapture(event.pointerId)
    const move = (moveEvent: PointerEvent): void => {
      const box = split.getBoundingClientRect()
      const ratio = Math.min(0.8, Math.max(0.2, (moveEvent.clientX - box.left) / box.width))
      split.style.setProperty('--ms-split', String(ratio))
      try {
        localStorage.setItem(SPLIT_KEY, String(ratio))
      } catch {
        // Preference only.
      }
    }
    divider.addEventListener('pointermove', move)
    divider.addEventListener('pointerup', () => divider.removeEventListener('pointermove', move), {
      once: true
    })
  })

  // ------------------------------------------------------------------ present / print
  let showing = 0
  let stageHtml = ''
  function show(index: number): void {
    const total = rendered.length
    showing = Math.max(0, Math.min(total - 1, index))
    const html = rendered[showing] ?? ''
    if (stageHtml !== html) {
      pauseVideos(stage)
      stage.innerHTML = html
      stageHtml = html
    }
    scaleStage()
    counter.textContent = `${showing + 1} / ${total}`
  }
  function scaleStage(): void {
    const scale = Math.min(window.innerWidth / meta.width, window.innerHeight / meta.height)
    root.style.setProperty('--ms-stage-scale', String(scale))
  }
  function onKey(event: KeyboardEvent): void {
    if (overlay.hidden || (event.key !== 'Escape' && isVideoEvent(event))) return
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(event.key)) show(showing + 1)
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(event.key)) show(showing - 1)
    else if (event.key === 'Home') show(0)
    else if (event.key === 'End') show(rendered.length - 1)
    else if (event.key === 'Escape') close()
    else return
    event.preventDefault()
  }
  function close(): void {
    overlay.hidden = true
    pauseVideos(stage)
    stage.replaceChildren()
    stageHtml = ''
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    goToSlide(editor, showing)
  }
  function present(index = 0): void {
    renderPreview()
    pauseVideos(root)
    overlay.hidden = false
    show(index)
    overlay.focus()
    overlay.requestFullscreen?.().catch(() => undefined)
  }
  overlay.tabIndex = -1
  overlay.addEventListener('click', (event) => {
    if (!isVideoEvent(event)) show(showing + (event.clientX > window.innerWidth / 2 ? 1 : -1))
  })
  document.addEventListener('keydown', onKey)
  document.addEventListener('fullscreenchange', () => {
    if (!overlay.hidden) scaleStage()
  })
  window.addEventListener('resize', () => {
    if (!overlay.hidden) scaleStage()
  })

  function print(): void {
    renderPreview()
    printArea.innerHTML = rendered.join('')
    const style = element('style')
    style.textContent = `@page { size: ${meta.width}px ${meta.height}px; margin: 0 }`
    printArea.prepend(style)
    window.print()
  }

  renderPreview()
  setStatus(exists ? 'Saved' : page ? 'New deck' : '')
  if (page && !exists) void save()

  return {
    editor,
    markdown: compose,
    save,
    present,
    destroy() {
      document.removeEventListener('keydown', onKey)
      cardResizeObserver.disconnect()
      cancelAnimationFrame(scaleFrame)
      pauseVideos(root)
      editor.destroy()
      root.replaceChildren()
    }
  }
}

export { slideRanges }
