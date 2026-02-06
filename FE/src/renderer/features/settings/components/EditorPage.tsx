export function EditorPage() {
  return (
    <div className="space-y-6">
      {/* Font */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Font</h3>
        <div className="flex items-center gap-3">
          <select
            className="px-3 py-1.5 rounded-lg text-sm border border-black/10 bg-white/50 text-neutral-ink outline-none"
            defaultValue="inter"
            disabled
          >
            <option value="inter">Inter</option>
            <option value="jetbrains-mono">JetBrains Mono</option>
            <option value="georgia">Georgia</option>
            <option value="merriweather">Merriweather</option>
            <option value="source-sans-pro">Source Sans Pro</option>
          </select>
          <span className="text-xs text-muted-text">Coming soon</span>
        </div>
      </section>

      {/* Font Size */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Font Size</h3>
        <div className="flex items-center gap-3">
          <select
            className="px-3 py-1.5 rounded-lg text-sm border border-black/10 bg-white/50 text-neutral-ink outline-none"
            defaultValue="14"
            disabled
          >
            <option value="12">12px</option>
            <option value="13">13px</option>
            <option value="14">14px</option>
            <option value="15">15px</option>
            <option value="16">16px</option>
          </select>
          <span className="text-xs text-muted-text">Coming soon</span>
        </div>
      </section>

      {/* Line Spacing */}
      <section>
        <h3 className="text-xs text-muted-text uppercase tracking-wider mb-3">Line Spacing</h3>
        <div className="flex items-center gap-3">
          <select
            className="px-3 py-1.5 rounded-lg text-sm border border-black/10 bg-white/50 text-neutral-ink outline-none"
            defaultValue="1.5"
            disabled
          >
            <option value="1.0">1.0</option>
            <option value="1.25">1.25</option>
            <option value="1.5">1.5</option>
            <option value="1.75">1.75</option>
            <option value="2.0">2.0</option>
          </select>
          <span className="text-xs text-muted-text">Coming soon</span>
        </div>
      </section>
    </div>
  )
}
