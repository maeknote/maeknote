import * as os from 'os'
import { existsSync } from 'fs'
import { BrowserWindow } from 'electron'
import type { IpcMain } from 'electron'
import { IPC_CHANNELS } from '../../shared/constants'
import type {
  TerminalCreateRequest,
  TerminalCreateResult,
  TerminalInputRequest,
  TerminalResizeRequest,
  TerminalCloseRequest
} from '../../shared/types'

// Lazy-loaded node-pty module — deferred to first terminal creation
// to prevent native module initialization from blocking app startup.
type NodePty = typeof import('node-pty')
let ptyModule: NodePty | null = null
let ptyLoadError: string | null = null

function loadPty(): NodePty {
  if (ptyLoadError) throw new Error(ptyLoadError)
  if (ptyModule) return ptyModule

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    ptyModule = require('node-pty') as NodePty
    return ptyModule
  } catch (err) {
    ptyLoadError = err instanceof Error ? err.message : String(err)
    console.error('[PTY] Failed to load node-pty:', ptyLoadError)
    throw new Error(`Terminal unavailable: ${ptyLoadError}`)
  }
}

// Hyper-style data batching: 16ms timer + 200KB size limit
const BATCH_INTERVAL = 16
const BATCH_SIZE_LIMIT = 200 * 1024

interface PtySession {
  pty: import('node-pty').IPty
  windowId: number
  disposables: import('node-pty').IDisposable[]
  flushTimer: NodeJS.Timeout | null
  buffer: string
}

const activeSessions = new Map<string, PtySession>()

let idCounter = 0
function generateTerminalId(): string {
  return `term_${Date.now()}_${++idCounter}`
}

function getDefaultShell(): string {
  if (process.platform === 'win32') {
    return process.env.COMSPEC || 'powershell.exe'
  }
  return process.env.SHELL || '/bin/zsh'
}

function getSenderWindow(windowId: number): BrowserWindow | null {
  return BrowserWindow.getAllWindows().find((w) => w.webContents.id === windowId) ?? null
}

function flushSession(session: PtySession, terminalId: string): void {
  if (session.flushTimer) {
    clearTimeout(session.flushTimer)
    session.flushTimer = null
  }
  if (session.buffer.length > 0) {
    const win = getSenderWindow(session.windowId)
    win?.webContents.send(IPC_CHANNELS.TERMINAL_OUTPUT, {
      terminalId,
      data: session.buffer
    })
    session.buffer = ''
  }
}

function destroySession(terminalId: string): void {
  const session = activeSessions.get(terminalId)
  if (!session) return
  if (session.flushTimer) clearTimeout(session.flushTimer)
  session.disposables.forEach((d) => d.dispose())
  try {
    session.pty.kill()
  } catch {
    // Ignore kill errors (e.g., process already exited)
  }
  activeSessions.delete(terminalId)
}

export function registerTerminalHandlers(
  ipcMain: IpcMain,
  workspaceContexts: Map<number, string | null>
): void {
  // terminal:create — spawn a new PTY (invoke, returns terminalId)
  ipcMain.handle(
    IPC_CHANNELS.TERMINAL_CREATE,
    async (event, req: TerminalCreateRequest): Promise<TerminalCreateResult> => {
      try {
        const pty = loadPty()
        const shell = getDefaultShell()
        const senderId = event.sender.id

        // Validate cwd: use request cwd, fallback to workspace, fallback to home
        const rawCwd = req.cwd || workspaceContexts.get(senderId) || os.homedir()
        const cwd = rawCwd && existsSync(rawCwd) ? rawCwd : os.homedir()

        const ptyProcess = pty.spawn(shell, ['-l'], {
          name: 'xterm-256color',
          cols: 80,
          rows: 24,
          cwd,
          env: {
            ...process.env,
            TERM_PROGRAM: 'MaekNote',
            COLORTERM: 'truecolor'
          }
        })

        const terminalId = generateTerminalId()
        const session: PtySession = {
          pty: ptyProcess,
          windowId: senderId,
          disposables: [],
          flushTimer: null,
          buffer: ''
        }

        // Data batching: accumulate output then flush at 16ms / 200KB
        const dataDisposable = ptyProcess.onData((data: string) => {
          session.buffer += data
          if (session.buffer.length >= BATCH_SIZE_LIMIT) {
            flushSession(session, terminalId)
          } else if (!session.flushTimer) {
            session.flushTimer = setTimeout(() => {
              flushSession(session, terminalId)
            }, BATCH_INTERVAL)
          }
        })

        const exitDisposable = ptyProcess.onExit(
          ({ exitCode, signal }: { exitCode: number; signal?: number }) => {
            // Flush remaining buffer before sending exit
            flushSession(session, terminalId)
            const win = getSenderWindow(session.windowId)
            win?.webContents.send(IPC_CHANNELS.TERMINAL_EXIT, {
              terminalId,
              exitCode,
              signal
            })
            session.disposables.forEach((d) => d.dispose())
            activeSessions.delete(terminalId)
          }
        )

        session.disposables.push(dataDisposable, exitDisposable)
        activeSessions.set(terminalId, session)

        return {
          success: true,
          terminalId,
          shell,
          pid: ptyProcess.pid
        }
      } catch (err) {
        return {
          success: false,
          error: err instanceof Error ? err.message : String(err)
        }
      }
    }
  )

  // terminal:input — write user keystrokes to PTY (fire-and-forget)
  ipcMain.on(IPC_CHANNELS.TERMINAL_INPUT, (event, req: TerminalInputRequest) => {
    const session = activeSessions.get(req.terminalId)
    if (session && session.windowId === event.sender.id) {
      session.pty.write(req.data)
    }
  })

  // terminal:resize — resize PTY dimensions (fire-and-forget)
  ipcMain.on(IPC_CHANNELS.TERMINAL_RESIZE, (event, req: TerminalResizeRequest) => {
    const session = activeSessions.get(req.terminalId)
    if (session && session.windowId === event.sender.id) {
      try {
        session.pty.resize(req.cols, req.rows)
      } catch {
        // Ignore resize errors (e.g., process already exited)
      }
    }
  })

  // terminal:close — kill PTY and clean up (fire-and-forget)
  ipcMain.on(IPC_CHANNELS.TERMINAL_CLOSE, (event, req: TerminalCloseRequest) => {
    const session = activeSessions.get(req.terminalId)
    if (session && session.windowId === event.sender.id) {
      destroySession(req.terminalId)
    }
  })
}

export function cleanupTerminalsForWindow(windowId: number): void {
  for (const [id, session] of activeSessions) {
    if (session.windowId === windowId) {
      destroySession(id)
    }
  }
}

export function cleanupAllTerminals(): void {
  for (const id of [...activeSessions.keys()]) {
    destroySession(id)
  }
}
