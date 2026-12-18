import { useEffect, useRef, useState, type ReactElement } from 'react'
import { matchesAllWords, searchWords } from '@shared/searchWords'
import { GripVertical, Plus } from 'lucide-react'
import {
  Button,
  ConfirmDialog,
  FloatingMenu,
  GlobalTooltip,
  MenuItem,
  MenuSeparator,
  PanelIcon,
  ToastContainer,
  ToastProvider,
  useToast
} from '@renderer/shared/components'
import type { ButtonProps } from '@renderer/shared/components'
import { useCanvas } from './model/useCanvas'
import type { CanvasMode } from './model/canvas'
import type { PreviewItem } from './model/types'
import './studio.css'

function ButtonGallery(): ReactElement {
  const [count, setCount] = useState(0)
  const variants: NonNullable<ButtonProps['variant']>[] = [
    'default',
    'destructive',
    'outline',
    'secondary',
    'ghost',
    'link'
  ]
  const sizes: NonNullable<ButtonProps['size']>[] = ['default', 'sm', 'compact', 'lg', 'icon']
  return (
    <div className="studio-examples">
      {variants.map((variant) => (
        <Button key={variant} variant={variant} onClick={() => setCount(count + 1)}>
          {variant}
        </Button>
      ))}
      {sizes.map((size) => (
        <Button
          key={size}
          size={size}
          aria-label={size === 'icon' ? 'Add example' : undefined}
          onClick={() => setCount(count + 1)}
        >
          {size === 'icon' ? <Plus /> : size}
        </Button>
      ))}
      {variants.map((variant) => (
        <Button key={`disabled-${variant}`} size="compact" variant={variant} disabled>
          {variant} disabled
        </Button>
      ))}
      <Button size="sm" disabled aria-busy="true">
        Saving…
      </Button>
      <Button size="compact" variant="ghost">
        Tab to check focus
      </Button>
      <Button asChild>
        <a href="#tokens">Anchor button</a>
      </Button>
      <output>Actions: {count}</output>
    </div>
  )
}

function OverlayGallery(): ReactElement {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [expanded, setExpanded] = useState(true)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const { showToast } = useToast()
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <div className="studio-examples">
      <Button
        variant="outline"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          setMenu({ x: rect.left, y: rect.bottom + 4 })
        }}
      >
        Open menu
      </Button>
      <Button variant="destructive" onClick={() => setConfirm(true)}>
        Confirm example
      </Button>
      <Button variant="secondary" onClick={() => showToast('Synthetic toast example', 'success')}>
        Show toast
      </Button>
      <button
        type="button"
        className="icon-button"
        aria-label="Toggle example panel"
        aria-pressed={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <PanelIcon side="left" isExpanded={expanded} />
      </button>
      <FloatingMenu isOpen={Boolean(menu)} position={menu} onClose={() => setMenu(null)}>
        <MenuItem
          label="Example action"
          onClick={() => {
            showToast('Example selected', 'info')
            setMenu(null)
          }}
        />
        <MenuSeparator />
        <MenuItem label="Disabled action" disabled />
      </FloatingMenu>
      <ConfirmDialog
        open={confirm}
        title="Remove synthetic example?"
        description="This demonstration changes no files or database records."
        items={['Example A', 'Example B']}
        confirmLabel="Remove example"
        busy={busy}
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setBusy(true)
          timer.current = setTimeout(() => {
            setBusy(false)
            setConfirm(false)
            showToast('Synthetic example removed', 'success')
          }, 500)
        }}
      />
    </div>
  )
}

function Tokens(): ReactElement {
  return (
    <div className="studio-examples">
      {[
        '--color-maek-red',
        '--color-warm-vellum',
        '--color-neutral-ink',
        '--color-muted-text',
        '--color-input-bg',
        '--color-destructive'
      ].map((token) => (
        <div key={token}>
          <div
            style={{
              width: 96,
              height: 48,
              background: `var(${token})`,
              border: '1px solid var(--color-input-border)'
            }}
          />
          <code>{token}</code>
        </div>
      ))}
      <p style={{ fontFamily: 'var(--font-sans)' }}>Interface typography · 0123456789</p>
      <code>Monospace data · 0123456789</code>
    </div>
  )
}

function NoteExample({ dense = false }: { dense?: boolean }): ReactElement {
  const [title, setTitle] = useState(dense ? 'Compact note' : 'Project note')
  const [body, setBody] = useState(
    'Synthetic content. Edit this text and switch canvases; your input stays here.'
  )
  return (
    <div className={`studio-note ${dense ? 'studio-note-dense' : ''}`}>
      <input
        aria-label="Example note title"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <textarea
        aria-label="Example note body"
        value={body}
        onChange={(event) => setBody(event.target.value)}
      />
      <Button size="sm" onClick={() => setBody(`${body}\nNew idea`)}>
        Add idea
      </Button>
    </div>
  )
}
function DenseNote(): ReactElement {
  return <NoteExample dense />
}
function CommandExample(): ReactElement {
  const [query, setQuery] = useState('')
  return (
    <div className="studio-note">
      <input
        aria-label="Example command search"
        placeholder="Search example commands"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {['Open synthetic note', 'Create sample card', 'Show example menu']
        .filter((name) => matchesAllWords(name, searchWords(query)))
        .map((name) => (
          <Button key={name} variant="ghost" onClick={() => setQuery(name)}>
            {name}
          </Button>
        ))}
    </div>
  )
}

const galleryItems: PreviewItem[] = [
  {
    id: 'buttons',
    name: 'Button variants, sizes and states',
    component: ButtonGallery,
    width: 620
  },
  {
    id: 'overlays',
    name: 'Menu, dialog, toast and panel icon',
    component: OverlayGallery,
    width: 620
  },
  { id: 'tokens', name: 'Design tokens and typography', component: Tokens, width: 620 }
]
const experimentItems: PreviewItem[] = [
  {
    id: 'note',
    name: 'NoteCard / Default',
    component: NoteExample,
    width: 360,
    position: { x: 0, y: 0 }
  },
  {
    id: 'compact-note',
    name: 'NoteCard / Compact',
    component: DenseNote,
    width: 320,
    position: { x: 420, y: 0 }
  },
  {
    id: 'commands',
    name: 'CommandMenu / Search',
    component: CommandExample,
    width: 420,
    position: { x: 0, y: 380 }
  }
]

function CopyName({ name }: { name: string }): ReactElement {
  const [status, setStatus] = useState('')
  const [fallback, setFallback] = useState(false)
  return (
    <div className="studio-copy-name">
      <button
        type="button"
        data-tooltip="Copy exact example name"
        onClick={() => {
          void Promise.resolve()
            .then(() => {
              if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
              return navigator.clipboard.writeText(name)
            })
            .then(() => {
              setStatus('Copied')
              setFallback(false)
            })
            .catch(() => {
              setStatus('Select and copy the name below.')
              setFallback(true)
            })
        }}
      >
        {name}
      </button>
      <span role="status" className="ml-2 text-xs text-muted-text">
        {status}
      </span>
      {fallback && (
        <input
          aria-label="Example name to copy"
          value={name}
          readOnly
          onFocus={(event) => event.currentTarget.select()}
          autoFocus
        />
      )}
    </div>
  )
}

function Canvas({
  mode,
  active,
  items
}: {
  mode: CanvasMode
  active: boolean
  items: PreviewItem[]
}): ReactElement {
  const { viewportRef, worldRef, zoomLabelRef, storageNoticeRef, actions } = useCanvas(
    mode,
    items,
    active
  )
  return (
    <section
      hidden={!active}
      role="tabpanel"
      id={`studio-${mode}`}
      aria-labelledby={`studio-tab-${mode}`}
      className="studio-panel"
    >
      <div className="studio-tools">
        <Button
          size="sm"
          variant="outline"
          aria-label="Zoom out"
          onClick={() => actions.current.zoom(1 / 1.2)}
        >
          −
        </Button>
        <output ref={zoomLabelRef}>100%</output>
        <Button
          size="sm"
          variant="outline"
          aria-label="Zoom in"
          onClick={() => actions.current.zoom(1.2)}
        >
          +
        </Button>
        <Button size="sm" variant="ghost" onClick={() => actions.current.fit()}>
          Fit
        </Button>
        <Button size="sm" variant="ghost" onClick={() => actions.current.reset()}>
          Reset camera
        </Button>
        <output ref={storageNoticeRef} role="status" />
      </div>
      <div
        ref={viewportRef}
        className="studio-viewport"
        tabIndex={0}
        role="region"
        aria-label={`${mode} canvas`}
        aria-describedby="studio-help"
      >
        <div
          ref={worldRef}
          className={`studio-world ${mode === 'experiments' ? 'studio-freeform' : 'studio-gallery'}`}
        >
          {items.map(({ component: Example, ...item }) => (
            <article
              key={item.id}
              data-canvas-item={item.id}
              className="studio-item"
              style={{ width: item.width }}
              aria-label={item.name}
            >
              <header className="studio-item-heading">
                <CopyName name={item.name} />
                {mode === 'experiments' && (
                  <button
                    type="button"
                    className="icon-button"
                    data-move-id={item.id}
                    aria-label={`Move ${item.name}`}
                    data-tooltip="Drag or use arrow keys to move"
                  >
                    <GripVertical size={16} />
                  </button>
                )}
              </header>
              <div data-preview className="studio-preview">
                <Example />
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

export function DesignStudio(): ReactElement {
  const [mode, setMode] = useState<CanvasMode>('gallery')
  const [dark, setDark] = useState(false)
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  }, [dark])
  return (
    <ToastProvider>
      <main className="design-studio">
        <header className="studio-header">
          <h1>Design Studio</h1>
          <div role="tablist" aria-label="Studio canvases">
            {(['gallery', 'experiments'] as const).map((value) => (
              <Button
                key={value}
                role="tab"
                id={`studio-tab-${value}`}
                aria-controls={`studio-${value}`}
                aria-selected={value === mode}
                tabIndex={value === mode ? 0 : -1}
                variant={mode === value ? 'secondary' : 'ghost'}
                onClick={() => setMode(value)}
                onKeyDown={(event) => {
                  if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
                    event.preventDefault()
                    const next =
                      event.key === 'Home'
                        ? 'gallery'
                        : event.key === 'End'
                          ? 'experiments'
                          : mode === 'gallery'
                            ? 'experiments'
                            : 'gallery'
                    setMode(next)
                    document.getElementById(`studio-tab-${next}`)?.focus()
                  }
                }}
              >
                {value === 'gallery' ? 'Components' : 'Experiments'}
              </Button>
            ))}
          </div>
          <Button size="sm" variant="outline" onClick={() => setDark(!dark)}>
            {dark ? 'Light theme' : 'Dark theme'}
          </Button>
        </header>
        <p id="studio-help" className="studio-help">
          Synthetic examples only. Pan with Space + drag, middle button, touch or the background.
          Zoom at the pointer with Ctrl/Cmd + wheel. Use arrow keys to pan or move a focused
          experiment handle.
        </p>
        <Canvas mode="gallery" active={mode === 'gallery'} items={galleryItems} />
        <Canvas mode="experiments" active={mode === 'experiments'} items={experimentItems} />
        <GlobalTooltip />
        <ToastContainer />
      </main>
    </ToastProvider>
  )
}
