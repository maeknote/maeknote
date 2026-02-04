const KEYBINDINGS = [
  { category: 'File', bindings: [
    { keys: '⌘ S', action: 'Save current note' },
    { keys: '⌘ N', action: 'Create new note' },
    { keys: '⌘ O', action: 'Open file picker' },
    { keys: '⌘ W', action: 'Close current tab' },
  ]},
  { category: 'Editor', bindings: [
    { keys: '⌘ B', action: 'Bold' },
    { keys: '⌘ I', action: 'Italic' },
    { keys: '⌘ Z', action: 'Undo' },
    { keys: '⌘ ⇧ Z', action: 'Redo' },
  ]},
  { category: 'Navigation', bindings: [
    { keys: '⌘ 1-9', action: 'Switch to tab' },
    { keys: '⌘ [', action: 'Toggle left sidebar' },
    { keys: '⌘ ]', action: 'Toggle right sidebar' },
  ]},
]

export function KeybindingsPage() {
  return (
    <div className="space-y-6">
      {KEYBINDINGS.map(({ category, bindings }) => (
        <section key={category}>
          <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">{category}</h3>
          <div className="rounded-lg border border-black/5 bg-white/40 divide-y divide-black/5">
            {bindings.map(({ keys, action }) => (
              <div key={keys} className="flex items-center justify-between px-3 py-2">
                <span className="text-sm text-neutral-ink">{action}</span>
                <kbd className="px-2 py-0.5 text-xs font-mono rounded bg-black/[0.04] text-muted-text border border-black/5">
                  {keys}
                </kbd>
              </div>
            ))}
          </div>
        </section>
      ))}

      <p className="text-xs text-muted-text">
        Custom keybindings will be available in a future update.
      </p>
    </div>
  )
}
