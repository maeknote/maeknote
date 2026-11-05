import { utilityProcess, type UtilityProcess } from 'electron'
import { isAbsolute, join } from 'node:path'
import {
  XLSX_PREVIEW_LIMITS as LIMITS,
  type XlsxPreviewRequest,
  type XlsxPreviewResult,
  type XlsxWorkerResponse
} from '../../../shared/xlsxPreview'

interface Job {
  owner: number
  request: XlsxPreviewRequest
  settle: (result: XlsxPreviewResult) => void
  child?: UtilityProcess
  timer?: ReturnType<typeof setTimeout>
  settled: boolean
  authorize: () => void
}

const cancelled: XlsxPreviewResult = {
  success: false,
  code: 'cancelled',
  error: 'Spreadsheet preview was cancelled.'
}

/** One active process app-wide. Every terminal job destroys its parser heap. */
export class XlsxPreviewSupervisor {
  private active: Job | null = null
  private queue: Job[] = []
  private stopped = false

  constructor(
    private readonly spawn: () => UtilityProcess = () =>
      utilityProcess.fork(join(__dirname, 'workers/xlsxPreviewWorker.js'), [], {
        serviceName: 'XLSX preview',
        execArgv: ['--max-old-space-size=256'],
        stdio: 'ignore'
      }),
    private readonly timeoutMs: number = LIMITS.timeoutMs
  ) {}

  read(
    owner: number,
    request: XlsxPreviewRequest,
    authorize: () => void = () => {}
  ): Promise<XlsxPreviewResult> {
    if (this.stopped) return Promise.resolve(cancelled)
    if (
      !request ||
      typeof request.requestId !== 'string' ||
      request.requestId.length > 128 ||
      !request.requestId ||
      typeof request.tabSessionId !== 'string' ||
      request.tabSessionId.length > 256 ||
      !request.tabSessionId ||
      typeof request.filePath !== 'string' ||
      !isAbsolute(request.filePath) ||
      request.filePath.length > 4096 ||
      (request.sheet !== undefined &&
        (typeof request.sheet !== 'string' || request.sheet.length > 256)) ||
      (request.sourceVersion !== undefined &&
        (typeof request.sourceVersion !== 'string' ||
          !/^[a-f0-9]{64}$/.test(request.sourceVersion)))
    ) {
      return Promise.resolve({
        success: false,
        code: 'invalid',
        error: 'Invalid spreadsheet request.'
      })
    }
    if (
      [this.active, ...this.queue].some(
        (job) => job?.owner === owner && job.request.requestId === request.requestId
      )
    )
      return Promise.resolve({
        success: false,
        code: 'invalid',
        error: 'Duplicate spreadsheet request.'
      })
    if (this.queue.length >= LIMITS.queuedJobs)
      return Promise.resolve({
        success: false,
        code: 'busy',
        error: 'Spreadsheet preview is busy. Please retry.'
      })
    return new Promise((settle) => {
      const job: Job = { owner, request, settle, settled: false, authorize }
      job.timer = setTimeout(
        () =>
          this.finishQueued(job, {
            success: false,
            code: 'timeout',
            error: 'Spreadsheet preview exceeded the queue wait limit.'
          }),
        (LIMITS.queuedJobs + 1) * this.timeoutMs
      )
      this.queue.push(job)
      this.pump()
    })
  }

  cancel(owner: number, requestId: string): void {
    for (const job of [...this.queue]) {
      if (job.owner === owner && job.request.requestId === requestId) this.finishQueued(job)
    }
    if (this.active?.owner === owner && this.active.request.requestId === requestId)
      this.finishActive(this.active, cancelled)
  }

  disposeOwner(owner: number): void {
    for (const job of [...this.queue]) if (job.owner === owner) this.finishQueued(job)
    if (this.active?.owner === owner) this.finishActive(this.active, cancelled)
  }

  shutdown(): void {
    this.stopped = true
    for (const job of [...this.queue]) this.finishQueued(job)
    if (this.active) this.finishActive(this.active, cancelled)
  }

  private finishQueued(job: Job, result: XlsxPreviewResult = cancelled): void {
    if (job.settled) return
    if (job.timer) clearTimeout(job.timer)
    this.queue = this.queue.filter((queued) => queued !== job)
    job.settled = true
    job.settle(result)
  }

  private pump(): void {
    if (this.active || this.stopped) return
    const job = this.queue.shift()
    if (!job) return
    if (job.timer) clearTimeout(job.timer)
    this.active = job
    try {
      job.authorize()
      const child = this.spawn()
      job.child = child
      job.timer = setTimeout(
        () =>
          this.finishActive(job, {
            success: false,
            code: 'timeout',
            error: 'Spreadsheet parsing exceeded the time limit.'
          }),
        this.timeoutMs
      )
      child.once('spawn', () => {
        if (job.settled) {
          child.kill()
          return
        }
        if (this.active === job) {
          try {
            job.authorize()
            child.postMessage(job.request)
          } catch {
            this.finishActive(job, {
              success: false,
              code: 'failed',
              error: 'Spreadsheet parser could not start.'
            })
          }
        }
      })
      child.on('message', (message: XlsxWorkerResponse) => {
        if (message?.requestId !== job.request.requestId || job.settled) return
        this.finishActive(job, message.result)
      })
      child.once('exit', () => {
        if (this.active !== job) return
        if (!job.settled) {
          job.settled = true
          job.settle({
            success: false,
            code: 'failed',
            error: 'Spreadsheet parser stopped before completing the preview.'
          })
        }
        if (job.timer) clearTimeout(job.timer)
        this.active = null
        this.pump()
      })
    } catch {
      if (job.timer) clearTimeout(job.timer)
      job.settled = true
      job.settle({ success: false, code: 'failed', error: 'Spreadsheet parser could not start.' })
      this.active = null
      this.pump()
    }
  }

  private finishActive(job: Job, result: XlsxPreviewResult): void {
    if (this.active !== job || job.settled) return
    job.settled = true
    if (job.timer) clearTimeout(job.timer)
    job.settle(result)
    // Wait for actual exit before starting another job; cancellation cannot overlap heaps.
    job.child?.kill()
  }
}

export const xlsxPreviewSupervisor = new XlsxPreviewSupervisor()
