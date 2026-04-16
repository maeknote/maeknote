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

### Persistent Terminal Host (Portal-Based Keep-Alive)

`TerminalView` is mounted once by `PersistentTerminalHost` (rendered from `MainLayout`) and lives outside the right panel's React subtree. The host owns a stable `<div data-terminal-mount>` node that is imperatively moved between two parents:

- **Active tab**: the slot inside `RightPanel` (via `setPortalTarget`)
- **Collapsed panel or chat tab**: an off-screen hidden host (`position: fixed; left: -99999`)

Because the portal target's DOM identity never changes, `useTerminal`'s cleanup does not run on tab/panel toggles — so xterm instance, PTY process, command history, and scrollback all survive.

Two pieces make this safe:

1. **Lazy activation**: `PersistentTerminalHost` returns `null` until `hasBeenActivated` flips on `terminalStore`. `RightPanel` triggers this on mount if the persisted tab is `terminal`, or when the user clicks the terminal tab. First-launch cost is paid only if the user actually uses the terminal.
2. **Synchronous parking**: When `RightPanel` unmounts (panel collapse), its `useLayoutEffect` cleanup calls `parkTerminalMount()` via the module-level refs in `persistentTerminalRefs.ts`, re-homing the mount node into the hidden host **before** React removes the slot — preventing an orphaned window where xterm's DOM briefly has no parent.

Tab state persists across sessions via `localStorage` (key: `rightPanelTab`, default: `terminal`).

---

## File Structure

```
src/main/terminal/
└── ptyManager.ts            # PTY lifecycle: spawn, I/O batching, cleanup

src/renderer/features/terminal/
├── index.ts                     # Barrel export (TerminalView, PersistentTerminalHost, store)
├── TerminalView.tsx             # Outer wrapper with instance key for restart
├── PersistentTerminalHost.tsx   # Portal host that keeps xterm + PTY alive across panel toggles
├── persistentTerminalRefs.ts    # Module-level refs for synchronous parking on RightPanel unmount
├── components/
│   └── TerminalToolbar.tsx      # Restart button shown on PTY exit
├── hooks/
│   └── useTerminal.ts           # Core hook: PTY creation, xterm mount, event wiring
├── stores/
│   └── terminalStore.ts         # Zustand: terminalId, isConnected, shell, hasBeenActivated, portalTarget
└── styles/
    └── terminal.css             # xterm CSS import + dark theme overrides

src/renderer/features/chat/
├── RightPanel.tsx               # Tab container (chat ↔ terminal); exposes portal slot
└── components/Header.tsx        # Toggle switch + session controls

src/renderer/layouts/
└── MainLayout.tsx               # Renders <PersistentTerminalHost /> once for the window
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
1. **Mount**: Waits for `workspaceStore.rootPath` to be non-null (3s timeout) so the PTY spawns in the workspace root instead of racing the startup restore, then spawns PTY via IPC and creates xterm Terminal + FitAddon
2. **Wire events**: `terminal.onData` → PTY input, `terminal.onResize` → PTY resize, PTY output → `terminal.write`
3. **Shift+Enter → LF**: `attachCustomKeyEventHandler` intercepts `Shift+Enter` keydown and sends `\n` to the PTY instead of xterm's default `\r`. This lets interactive prompts (Claude Code, Python REPL, etc.) insert a literal newline without submitting, since they treat `\r` as submit and `\n` as newline.
4. **Auto-fit + first open**: ResizeObserver on container, debounced 100ms → opens xterm on the first non-zero container size (handles the portal-into-visible-slot case) and calls `fitAddon.fit()`
5. **Cleanup**: Dispose xterm, disconnect IPC listeners, disconnect ResizeObserver, close PTY

Because the portal target is stable across tab/panel toggles (see "Persistent Terminal Host" above), `useTerminal`'s cleanup effectively runs only on window close — so the PTY outlives right-panel collapse, chat-tab switches, and other in-session UI changes.

React StrictMode safe: cleanup disposes terminal permanently; remount creates new instance.

---

## Related Documents

- [docs/features/chat.md](./chat.md) - Chat panel (shares right panel with terminal)
- [ARCHITECTURE.md](../../ARCHITECTURE.md) - System architecture overview
