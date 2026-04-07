# Terminal Feature

> Embedded PTY terminal with xterm.js, integrated into the right panel alongside chat

---

## System Overview

```
┌──────────────────────────────────────────────────────────┐
│  Right Panel (RightPanel.tsx)                              │
│  ┌──────────────────────────────────────────────────────┐│
│  │ Header                                                ││
│  │  [Terminal|Chat toggle]  [Session title ▼] [×]        ││
│  └──────────────────────────────────────────────────────┘│
│  ┌──────────────────────────────────────────────────────┐│
│  │ TerminalView (visible when terminal tab active)       ││
│  │  ┌──────────────────────────────────────────────────┐││
│  │  │ xterm.js canvas (FitAddon for auto-resize)       │││
│  │  └──────────────────────────────────────────────────┘││
│  │  [TerminalToolbar: Restart button when disconnected]  ││
│  └──────────────────────────────────────────────────────┘│
│  ┌──────────────────────────────────────────────────────┐│
│  │ ChatPanel (visible when chat tab active)              ││
│  └──────────────────────────────────────────────────────┘│
└──────────────────────────────────────────────────────────┘
```

---

## Architecture

### IPC Channels

| Channel | Direction | Transport | Purpose |
|---------|-----------|-----------|---------|
| `terminal:create` | Renderer → Main | `invoke` | Spawn PTY, returns `terminalId` |
| `terminal:input` | Renderer → Main | `send` | User keystrokes (fire-and-forget) |
| `terminal:resize` | Renderer → Main | `send` | Terminal resize (cols/rows) |
| `terminal:close` | Renderer → Main | `send` | Kill PTY process |
| `terminal:output` | Main → Renderer | `on` | PTY stdout data (batched) |
| `terminal:exit` | Main → Renderer | `on` | PTY process exited |

High-frequency channels (`input`, `resize`, `output`) use `send`/`on` (fire-and-forget) to avoid `invoke` overhead.

### Data Batching (Hyper Pattern)

PTY output is not sent immediately. The main process buffers output and flushes on either condition:
- **16ms timer** (1 frame) expires
- **200KB buffer size** reached

This prevents renderer overload during high-throughput output (e.g., `cat` large file).

### Keep-Alive Tab Switching

Both ChatPanel and TerminalView are always mounted. Tab switching uses `visibility: hidden` + `height: 0` + `overflow: hidden` + `position: absolute` to hide the inactive panel, preserving:
- Terminal state (command history, working directory, running processes)
- Chat state (input text, scroll position, messages)
- xterm.js instance (no re-creation on tab switch)

Tab state persists across sessions via `localStorage` (key: `rightPanelTab`, default: `terminal`).

---

## File Structure

```
src/main/terminal/
└── ptyManager.ts            # PTY lifecycle: spawn, I/O batching, cleanup

src/renderer/features/terminal/
├── index.ts                 # Barrel export (TerminalView)
├── TerminalView.tsx         # Outer wrapper with instance key for restart
├── components/
│   └── TerminalToolbar.tsx  # Restart button shown on PTY exit
├── hooks/
│   └── useTerminal.ts       # Core hook: PTY creation, xterm mount, event wiring
├── stores/
│   └── terminalStore.ts     # Zustand: terminalId, isConnected, shell
└── styles/
    └── terminal.css         # xterm CSS import + dark theme overrides

src/renderer/features/chat/
├── RightPanel.tsx           # Tab container (chat ↔ terminal)
└── components/Header.tsx    # Toggle switch + session controls
```

### Key Dependencies

| Package | Purpose |
|---------|---------|
| `@xterm/xterm` | Terminal UI renderer (canvas-based) |
| `@xterm/addon-fit` | Auto-fit terminal to container dimensions |
| `node-pty` | Native PTY spawner (compiled per platform) |

---

## PTY Manager (Main Process)

**File:** `src/main/terminal/ptyManager.ts`

- Spawns the default shell per platform (`$SHELL` or `/bin/zsh` on macOS/Linux, `COMSPEC` or `powershell.exe` on Windows)
- Sets `TERM=xterm-256color` and `COLORTERM=truecolor`
- Uses workspace path as initial `cwd` (falls back to `$HOME`)
- Maintains a session `Map<string, PtySession>` keyed by generated terminal IDs (`term_<timestamp>_<counter>`)
- Window-scoped cleanup: all PTYs for a window are killed when the window closes
- App-level cleanup: `cleanupAllTerminals()` called on `window-all-closed`

---

## useTerminal Hook (Renderer)

**File:** `src/renderer/features/terminal/hooks/useTerminal.ts`

Lifecycle:
1. **Mount**: Spawns PTY via IPC, creates xterm Terminal + FitAddon
2. **Wire events**: `terminal.onData` → PTY input, `terminal.onResize` → PTY resize, PTY output → `terminal.write`
3. **Auto-fit**: ResizeObserver on container, debounced 100ms → `fitAddon.fit()`
4. **Visibility**: Deferred `terminal.open()` if container starts hidden; re-fit on visibility change
5. **Cleanup**: Dispose xterm, disconnect IPC listeners, disconnect ResizeObserver, close PTY

React StrictMode safe: cleanup disposes terminal permanently; remount creates new instance.

---

## Related Documents

- [docs/features/chat.md](./chat.md) - Chat panel (shares right panel with terminal)
- [ARCHITECTURE.md](../../ARCHITECTURE.md) - System architecture overview
