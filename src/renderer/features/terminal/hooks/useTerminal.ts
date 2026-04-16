import { useEffect, useRef, type RefObject } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { useTerminalStore } from '../stores/terminalStore'
import { useWorkspaceStore } from '../../explorer/stores/workspaceStore'
import type { IDisposable } from '@xterm/xterm'

const RESIZE_DEBOUNCE_MS = 100
const WORKSPACE_WAIT_TIMEOUT_MS = 3000

/**
 * Wait for the workspace store's rootPath to become non-null. Resolves
 * immediately if already set, otherwise subscribes until it is set or the
 * timeout elapses (e.g. user hasn't opened any workspace). Ensures the PTY
 * spawns in the workspace root instead of racing with the startup restore.
 */
function waitForWorkspaceRootPath(): Promise<string | null> {
  const current = useWorkspaceStore.getState().rootPath
  if (current !== null) return Promise.resolve(current)

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      unsub()
      resolve(useWorkspaceStore.getState().rootPath)
    }, WORKSPACE_WAIT_TIMEOUT_MS)
    const unsub = useWorkspaceStore.subscribe((state, prev) => {
      if (state.rootPath !== prev.rootPath && state.rootPath !== null) {
        clearTimeout(timer)
        unsub()
        resolve(state.rootPath)
      }
    })
  })
}

export function useTerminal(
  containerRef: RefObject<HTMLDivElement | null>,
  visible: boolean
): void {
  const terminalRef = useRef<Terminal | null>(null)
  const fitAddonRef = useRef<FitAddon | null>(null)
  const terminalIdRef = useRef<string | null>(null)
  const openedRef = useRef(false)

  // Main setup effect — runs once on mount
  useEffect(() => {
    const container = containerRef.current
    if (!container) return undefined

    const disposables: IDisposable[] = []
    let unsubOutput: (() => void) | null = null
    let unsubExit: (() => void) | null = null
    let resizeObserver: ResizeObserver | null = null
    let resizeTimer: ReturnType<typeof setTimeout> | null = null
    let disposed = false

    const terminal = new Terminal({
      fontFamily: "'JetBrains Mono', 'SF Mono', 'Consolas', 'Menlo', monospace",
      fontSize: 13,
      lineHeight: 1.4,
      cursorBlink: true,
      cursorStyle: 'bar',
      scrollback: 5000,
      macOptionIsMeta: true,
      allowTransparency: false,
      theme: {
        background: '#0d0d0d',
        foreground: '#d4d4d4',
        cursor: '#d4d4d4',
        selectionBackground: 'rgba(255, 255, 255, 0.15)',
        black: '#0d0d0d',
        red: '#f44747',
        green: '#6a9955',
        yellow: '#d7ba7d',
        blue: '#569cd6',
        magenta: '#c586c0',
        cyan: '#4ec9b0',
        white: '#d4d4d4',
        brightBlack: '#808080',
        brightRed: '#f44747',
        brightGreen: '#6a9955',
        brightYellow: '#d7ba7d',
        brightBlue: '#569cd6',
        brightMagenta: '#c586c0',
        brightCyan: '#4ec9b0',
        brightWhite: '#ffffff'
      }
    })

    const fitAddon = new FitAddon()
    terminal.loadAddon(fitAddon)

    terminalRef.current = terminal
    fitAddonRef.current = fitAddon
    openedRef.current = false

    async function init(): Promise<void> {
      if (disposed) return

      // Wait for workspace restoration before spawning the PTY so the shell
      // opens in the workspace root. Without this, terminal activation during
      // cold start races ahead of the async workspace load and we'd spawn in
      // the home directory.
      const rootPath = await waitForWorkspaceRootPath()
      if (disposed) return
      const result = await window.api.terminalCreate({ cwd: rootPath ?? undefined })

      // StrictMode guard: if cleanup ran while we awaited, close the just-spawned PTY
      if (disposed) {
        if (result.success) {
          window.api.terminalClose(result.terminalId)
        }
        return
      }

      if (!result.success) {
        console.error('Failed to create terminal:', result.error)
        return
      }

      const { terminalId, shell } = result
      terminalIdRef.current = terminalId
      useTerminalStore.getState().setTerminal(terminalId, shell)

      // Wire PTY output → terminal display (before open, so no data is missed)
      unsubOutput = window.api.onTerminalOutput((payload) => {
        if (payload.terminalId === terminalId) {
          terminal.write(payload.data)
        }
      })

      // Wire PTY exit → store update
      unsubExit = window.api.onTerminalExit((payload) => {
        if (payload.terminalId === terminalId) {
          terminal.writeln(`\r\n\x1b[90m[Process exited with code ${payload.exitCode}]\x1b[0m`)
          useTerminalStore.getState().setDisconnected()
        }
      })

      // Open terminal on the container only if it has real dimensions
      // (skip if hidden via visibility:hidden / height:0 — the visibility effect handles deferred open)
      if (container!.offsetHeight > 0) {
        terminal.open(container!)
        openedRef.current = true
        fitAddon.fit()
        terminal.focus()
      }

      // Wire user input → PTY
      disposables.push(
        terminal.onData((data) => {
          window.api.terminalInput(terminalId, data)
        })
      )

      // Shift+Enter → send LF (\n) instead of CR (\r). Terminals have no
      // distinct byte sequence for Shift+Enter, so xterm normally sends the
      // same \r as plain Enter. Interactive prompts (Claude Code, Python
      // REPL, etc.) treat \r as submit and \n as literal newline, so this
      // lets users insert newlines without submitting.
      terminal.attachCustomKeyEventHandler((event) => {
        if (event.type === 'keydown' && event.key === 'Enter' && event.shiftKey) {
          window.api.terminalInput(terminalId, '\n')
          return false
        }
        return true
      })

      // Wire resize → PTY
      disposables.push(
        terminal.onResize(({ cols, rows }) => {
          window.api.terminalResize(terminalId, cols, rows)
        })
      )

      // ResizeObserver: auto-fit on size changes and open xterm on first real size
      // (covers the case where the terminal is portaled into a visible slot after
      // being mounted inside a hidden off-screen host).
      resizeObserver = new ResizeObserver(() => {
        if (resizeTimer) clearTimeout(resizeTimer)
        resizeTimer = setTimeout(() => {
          if (disposed) return
          const c = containerRef.current
          const term = terminalRef.current
          if (!c || !term) return
          if (!openedRef.current && c.offsetHeight > 0) {
            term.open(c)
            openedRef.current = true
          }
          fitAddonRef.current?.fit()
        }, RESIZE_DEBOUNCE_MS)
      })
      resizeObserver.observe(container!)
    }

    init()

    // Cleanup
    return () => {
      disposed = true
      if (resizeTimer) clearTimeout(resizeTimer)
      resizeObserver?.disconnect()
      disposables.forEach((d) => d.dispose())
      unsubOutput?.()
      unsubExit?.()
      terminal.dispose()
      terminalRef.current = null
      fitAddonRef.current = null
      openedRef.current = false

      const tid = terminalIdRef.current
      if (tid) {
        window.api.terminalClose(tid)
        terminalIdRef.current = null
      }
      useTerminalStore.getState().reset()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Visibility change: open terminal if not yet opened, then re-fit
  useEffect(() => {
    if (!visible || !terminalRef.current || !fitAddonRef.current) return undefined

    const container = containerRef.current
    if (!container) return undefined

    // Deferred open: if terminal was created while hidden, open it now
    const timer = setTimeout(() => {
      const terminal = terminalRef.current
      const fitAddon = fitAddonRef.current
      if (!terminal || !fitAddon) return

      if (!openedRef.current && container.offsetHeight > 0) {
        terminal.open(container)
        openedRef.current = true
      }
      fitAddon.fit()
      terminal.focus()
    }, 50)

    return () => clearTimeout(timer)
  }, [visible]) // eslint-disable-line react-hooks/exhaustive-deps
}
