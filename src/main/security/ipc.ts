import type { IpcMain, IpcMainEvent, IpcMainInvokeEvent, WebContents } from 'electron'
import { isAppDocument } from '../../shared/appDocument'
import { IPC_CHANNELS } from '../../shared/constants'

export type IpcRegistrar = Pick<IpcMain, 'handle'> & {
  on: (channel: string, handler: Parameters<IpcMain['on']>[1]) => void
  readonly kind: 'verified-app-ipc'
}
type IncomingEvent = IpcMainEvent | IpcMainInvokeEvent
const rechecks = new WeakMap<IncomingEvent, () => Promise<void>>()
const mutationChecks = new WeakMap<IncomingEvent, () => void>()

/** Atomic writers call this again at each filesystem mutation. */
export function revalidateMutation(event: IncomingEvent): void {
  mutationChecks.get(event)?.()
}

/** Queue adapters recheck the original document and request when work starts. */
export async function revalidateRequest(event: IncomingEvent): Promise<void> {
  await rechecks.get(event)?.()
}
interface DocumentTicket {
  owner: number
  epoch: number
  context: number
}

/** All public handlers enter here, including handlers in feature modules. */
export class IpcSecurity {
  private readonly windows = new Map<number, { contents: WebContents; epoch: number }>()
  constructor(
    private readonly documentUrl: string,
    private readonly revoke: (owner: number, closed: boolean) => void,
    private readonly contextGeneration: (owner: number) => number = () => 0
  ) {}

  register(contents: WebContents): void {
    const state = { contents, epoch: 0 }
    this.windows.set(contents.id, state)
    contents.on('did-navigate', () => {
      state.epoch++
      this.revoke(contents.id, false)
    })
    contents.once('destroyed', () => {
      this.windows.delete(contents.id)
      this.revoke(contents.id, true)
    })
  }

  capture(event: IncomingEvent): DocumentTicket {
    const state = this.windows.get(event.sender.id)
    if (
      !state ||
      state.contents !== event.sender ||
      event.sender.isDestroyed() ||
      !event.senderFrame ||
      event.senderFrame !== event.sender.mainFrame ||
      !isAppDocument(event.senderFrame.url, this.documentUrl) ||
      !isAppDocument(event.sender.getURL(), this.documentUrl)
    )
      throw new Error('This request is not from the app document')
    return {
      owner: event.sender.id,
      epoch: state.epoch,
      context: this.contextGeneration(event.sender.id)
    }
  }

  current(ticket: DocumentTicket, allowContextChange = false): void {
    const state = this.windows.get(ticket.owner)
    if (
      !state ||
      state.contents.isDestroyed() ||
      state.epoch !== ticket.epoch ||
      (!allowContextChange && this.contextGeneration(ticket.owner) !== ticket.context) ||
      !isAppDocument(state.contents.getURL(), this.documentUrl)
    )
      throw new Error('The app document changed while the request was running')
  }

  registrar(
    raw: IpcMain,
    authorize: (event: IncomingEvent, channel: string, args: unknown[]) => Promise<void> | void,
    authorizeSync: (event: IpcMainEvent, channel: string, args: unknown[]) => void,
    authorizeMutation: (event: IncomingEvent, channel: string, args: unknown[]) => void = () => {}
  ): IpcRegistrar {
    return {
      kind: 'verified-app-ipc',
      handle: (channel, handler) =>
        raw.handle(channel, async (event, ...args: unknown[]) => {
          const ticket = this.capture(event)
          mutationChecks.set(event, () => {
            this.current(ticket)
            authorizeMutation(event, channel, args)
          })
          rechecks.set(event, async () => {
            this.current(ticket)
            await authorize(event, channel, args)
            this.current(ticket)
          })
          await authorize(event, channel, args)
          this.current(ticket)
          const result: unknown = await handler(event, ...args)
          this.current(ticket, channel === IPC_CHANNELS.WINDOW_SET_WORKSPACE_CONTEXT)
          return result
        }),
      on: (channel, handler) => {
        raw.on(channel, (event, ...args: unknown[]) => {
          const deny = (): void => {
            event.returnValue = { success: false, error: 'This request is not allowed' }
          }
          try {
            this.capture(event)
            authorizeSync(event, channel, args)
            // `sendSync` blocks the renderer until it is answered, so a handler
            // that fails after an await must still set a return value.
            void Promise.resolve(handler(event, ...args)).catch(deny)
          } catch {
            deny()
          }
        })
      }
    }
  }
}
