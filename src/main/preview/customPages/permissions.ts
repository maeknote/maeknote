// Saves from a free page without a grant wait here until the user answers in
// the app or the request times out. One mount has at most one request; later
// saves join it so the user sees a single prompt.

import { randomUUID } from 'crypto'
import type { CustomPagePermissionEvent, CustomPagePermissionRequest } from '../../../shared/types'

export interface PermissionTarget {
  mountId: string
  /** webContents id of the window that shows the page. */
  ownerId: number
  root: string
  page: string
  scope: string
}

interface PendingPermission {
  requestId: string
  target: PermissionTarget
  files: Set<string>
  waiters: Array<(granted: boolean) => void>
  timer: ReturnType<typeof setTimeout>
}

export class PermissionRequests {
  private readonly byId = new Map<string, PendingPermission>()
  private readonly byMount = new Map<string, PendingPermission>()

  constructor(
    private readonly notify: (ownerId: number, event: CustomPagePermissionEvent) => void,
    private readonly timeoutMs: number
  ) {}

  wait(target: PermissionTarget, files: string[]): Promise<boolean> {
    let pending = this.byMount.get(target.mountId)
    const created = !pending
    if (!pending) {
      const request: PendingPermission = {
        requestId: randomUUID(),
        target,
        files: new Set(),
        waiters: [],
        timer: setTimeout(() => this.settle(request, false), this.timeoutMs)
      }
      request.timer.unref?.()
      pending = request
      this.byId.set(request.requestId, request)
      this.byMount.set(target.mountId, request)
    }
    const before = pending.files.size
    for (const file of files) pending.files.add(file)
    const current = pending
    const result = new Promise<boolean>((resolve) => current.waiters.push(resolve))
    if (created || pending.files.size !== before)
      this.notify(target.ownerId, { ...this.describe(pending), status: 'pending' })
    return result
  }

  get(requestId: string): PermissionTarget | null {
    return this.byId.get(requestId)?.target ?? null
  }

  current(mountId: string): CustomPagePermissionRequest | null {
    const pending = this.byMount.get(mountId)
    return pending ? this.describe(pending) : null
  }

  resolve(requestId: string, granted: boolean): void {
    const pending = this.byId.get(requestId)
    if (pending) this.settle(pending, granted)
  }

  /** Answers every waiting request for `page`, e.g. after a grant from the toolbar. */
  resolvePage(root: string, page: string, granted: boolean): void {
    for (const pending of [...this.byId.values()])
      if (pending.target.root === root && pending.target.page === page)
        this.settle(pending, granted)
  }

  cancelMount(mountId: string): void {
    const pending = this.byMount.get(mountId)
    if (pending) this.settle(pending, false)
  }

  close(): void {
    for (const pending of [...this.byId.values()]) this.settle(pending, false)
  }

  private describe(pending: PendingPermission): CustomPagePermissionRequest {
    return {
      requestId: pending.requestId,
      mountId: pending.target.mountId,
      page: pending.target.page,
      scope: pending.target.scope,
      files: [...pending.files]
    }
  }

  private settle(pending: PendingPermission, granted: boolean): void {
    if (this.byId.get(pending.requestId) !== pending) return
    clearTimeout(pending.timer)
    this.byId.delete(pending.requestId)
    this.byMount.delete(pending.target.mountId)
    this.notify(pending.target.ownerId, { ...this.describe(pending), status: 'closed' })
    for (const resolve of pending.waiters) resolve(granted)
  }
}
