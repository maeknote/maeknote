import { useEffect, useRef, type RefObject } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { useTerminalStore } from '../stores/terminalStore'
import type { IDisposable } from '@xterm/xterm'

const RESIZE_DEBOUNCE_MS = 100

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

      // Spawn PTY in main process
      const result = await window.api.terminalCreate({})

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

      // Wire resize → PTY
      disposables.push(
        terminal.onResize(({ cols, rows }) => {
          window.api.terminalResize(terminalId, cols, rows)
        })
      )

      // ResizeObserver for auto-fit
      resizeObserver = new ResizeObserver(() => {
        if (resizeTimer) clearTimeout(resizeTimer)
        resizeTimer = setTimeout(() => {
          if (!disposed) {
            fitAddonRef.current?.fit()
          }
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
