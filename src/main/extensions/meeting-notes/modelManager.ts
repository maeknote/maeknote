import { app, shell } from 'electron'
import { createHash } from 'crypto'
import { createReadStream, createWriteStream } from 'fs'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'fs/promises'
import { existsSync } from 'fs'
import { get } from 'http'
import { get as getSecure } from 'https'
import { dirname, join } from 'path'
import { EventEmitter } from 'events'
import {
  MEETING_NOTES_MODEL_CATALOG,
  MEETING_NOTES_MODEL_MANIFEST_URL,
  getMeetingModelCatalogItem,
  isMeetingTranscriptionModel,
  type MeetingModelCatalogItem,
  type MeetingModelDownloadProgress,
  type MeetingModelManifest,
  type MeetingModelManifestItem,
  type MeetingModelStatus,
  type MeetingTranscriptionModel
} from '../../../shared/meeting-notes'

interface StoredModelMetadata {
  sha256: string
  sizeBytes: number
  downloadedAt: number
  manifestUrl: string
}

interface StoredModelMetadataFile {
  version: 1
  models: Partial<Record<MeetingTranscriptionModel, StoredModelMetadata>>
}

interface ActiveDownload {
  request: ReturnType<typeof get> | ReturnType<typeof getSecure>
  tempPath: string
}

interface MeetingNotesModelManagerOptions {
  userDataPath?: string
  resourceRoots?: string[]
  manifestUrl?: string
  openPath?: (path: string) => Promise<string>
}

const MODEL_METADATA_FILE = 'models.json'
const MODEL_CACHE_FOLDER = join('meeting-notes', 'models')

function now(): number {
  return Date.now()
}

function getResourceRoots(): string[] {
  const envRoot = process.env.MAEKNOTE_MEETING_NOTES_RESOURCE_ROOT
  const roots = [envRoot, join(process.cwd(), 'resources', 'meeting-notes')].filter(
    (value): value is string => Boolean(value)
  )
  if (process.resourcesPath) roots.unshift(join(process.resourcesPath, 'meeting-notes'))
  return Array.from(new Set(roots))
}

function findExistingFile(paths: string[]): string | null {
  return paths.find((candidate) => existsSync(candidate)) ?? null
}

async function safeStatFile(path: string): Promise<{ size: number } | null> {
  try {
    const fileStats = await stat(path)
    return fileStats.isFile() ? { size: fileStats.size } : null
  } catch {
    return null
  }
}

async function readMetadata(metadataPath: string): Promise<StoredModelMetadataFile> {
  try {
    const metadata = JSON.parse(await readFile(metadataPath, 'utf-8')) as unknown
    if (
      metadata &&
      typeof metadata === 'object' &&
      (metadata as StoredModelMetadataFile).version === 1
    ) {
      return metadata as StoredModelMetadataFile
    }
  } catch {
    // Missing or malformed metadata means no user-downloaded model is trusted yet.
  }
  return { version: 1, models: {} }
}

async function writeMetadata(
  metadataPath: string,
  metadata: StoredModelMetadataFile
): Promise<void> {
  await mkdir(dirname(metadataPath), { recursive: true })
  await writeFile(metadataPath, JSON.stringify(metadata, null, 2), 'utf-8')
}

async function sha256File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const input = createReadStream(path)
    input.on('data', (chunk) => hash.update(chunk))
    input.on('error', reject)
    input.on('end', () => resolve(hash.digest('hex')))
  })
}

function parseManifest(value: unknown): MeetingModelManifest {
  if (!value || typeof value !== 'object') {
    throw new Error('Model manifest is not a JSON object')
  }
  const manifest = value as MeetingModelManifest
  if (manifest.version !== 1 || !Array.isArray(manifest.models)) {
    throw new Error('Model manifest has an unsupported schema')
  }
  for (const model of manifest.models) {
    if (
      !isMeetingTranscriptionModel(model.id) ||
      typeof model.fileName !== 'string' ||
      typeof model.sha256 !== 'string' ||
      typeof model.sizeBytes !== 'number' ||
      typeof model.downloadUrl !== 'string'
    ) {
      throw new Error('Model manifest contains an invalid model entry')
    }
  }
  return manifest
}

function requestUrl(url: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https:') ? getSecure : get
    const req = client(url, (response) => {
      if (
        response.statusCode &&
        response.statusCode >= 300 &&
        response.statusCode < 400 &&
        response.headers.location
      ) {
        response.resume()
        void requestUrl(new URL(response.headers.location, url).toString()).then(resolve, reject)
        return
      }
      if (response.statusCode !== 200) {
        response.resume()
        reject(new Error(`Download request failed with HTTP ${response.statusCode ?? 'unknown'}`))
        return
      }
      const chunks: Buffer[] = []
      response.on('data', (chunk: Buffer) => chunks.push(chunk))
      response.on('end', () => resolve(Buffer.concat(chunks)))
    })
    req.on('error', reject)
    req.end()
  })
}

async function fetchManifest(url: string): Promise<MeetingModelManifest> {
  const bytes = await requestUrl(url)
  return parseManifest(JSON.parse(bytes.toString('utf-8')))
}

function createStatus(
  catalogItem: MeetingModelCatalogItem,
  patch: Partial<MeetingModelStatus>
): MeetingModelStatus {
  return {
    id: catalogItem.id,
    label: catalogItem.label,
    fileName: catalogItem.fileName,
    state: 'missing',
    source: null,
    path: null,
    removable: false,
    approximateSizeBytes: catalogItem.approximateSizeBytes,
    sizeBytes: null,
    expectedSha256: null,
    actualSha256: null,
    progress: null,
    error: null,
    updatedAt: now(),
    ...patch
  }
}

export class MeetingNotesModelManager extends EventEmitter {
  private readonly activeDownloads = new Map<MeetingTranscriptionModel, ActiveDownload>()
  private readonly transientStatuses = new Map<MeetingTranscriptionModel, MeetingModelStatus>()

  constructor(private readonly options: MeetingNotesModelManagerOptions = {}) {
    super()
  }

  getCatalog(): MeetingModelCatalogItem[] {
    return MEETING_NOTES_MODEL_CATALOG
  }

  getUserModelDirectory(): string {
    return this.getModelCacheDir()
  }

  async getStatuses(): Promise<MeetingModelStatus[]> {
    return Promise.all(MEETING_NOTES_MODEL_CATALOG.map((item) => this.getStatus(item.id)))
  }

  async getStatus(model: MeetingTranscriptionModel): Promise<MeetingModelStatus> {
    const transient = this.transientStatuses.get(model)
    if (
      transient &&
      ['downloading', 'verifying', 'failed', 'cancelled', 'removing'].includes(transient.state)
    ) {
      return transient
    }

    const item = getMeetingModelCatalogItem(model)
    const envDir = process.env.MAEKNOTE_WHISPER_CPP_MODEL_DIR
    const envPath = envDir ? join(envDir, item.fileName) : null
    if (envPath && (await safeStatFile(envPath))) {
      return createStatus(item, {
        state: 'ready',
        source: 'env',
        path: envPath,
        sizeBytes: (await safeStatFile(envPath))?.size ?? null
      })
    }

    const userPath = this.getModelPath(model)
    const userStats = await safeStatFile(userPath)
    if (userStats) {
      const metadata = (await readMetadata(this.getModelMetadataPath())).models[model]
      if (metadata && metadata.sizeBytes === userStats.size) {
        return createStatus(item, {
          state: 'ready',
          source: 'userData',
          path: userPath,
          removable: true,
          sizeBytes: userStats.size,
          expectedSha256: metadata.sha256,
          actualSha256: metadata.sha256
        })
      }
      return createStatus(item, {
        state: 'failed',
        source: 'userData',
        path: userPath,
        removable: true,
        sizeBytes: userStats.size,
        error: 'Downloaded model metadata is missing or does not match the file size'
      })
    }

    const resourcePath = findExistingFile(
      this.getResourceRoots().flatMap((root) => [
        join(root, 'models', item.fileName),
        join(root, 'whisper.cpp', 'models', item.fileName)
      ])
    )
    if (resourcePath) {
      return createStatus(item, {
        state: 'ready',
        source: 'resource',
        path: resourcePath,
        sizeBytes: (await safeStatFile(resourcePath))?.size ?? null
      })
    }

    return createStatus(item, {})
  }

  async getReadyModelPath(model: MeetingTranscriptionModel): Promise<string | null> {
    const status = await this.getStatus(model)
    return status.state === 'ready' ? status.path : null
  }

  async download(model: MeetingTranscriptionModel): Promise<MeetingModelStatus> {
    if (this.activeDownloads.has(model)) return this.getStatus(model)

    const existing = await this.getStatus(model)
    if (existing.state === 'ready' && existing.source === 'userData') return existing

    let manifestModel: MeetingModelManifestItem
    try {
      const manifest = await fetchManifest(this.getManifestUrl())
      const resolvedManifestModel = manifest.models.find((item) => item.id === model)
      if (!resolvedManifestModel) {
        throw new Error(`Model ${model} is not available in the manifest`)
      }
      if (resolvedManifestModel.fileName !== getMeetingModelCatalogItem(model).fileName) {
        throw new Error(`Manifest file name does not match ${model}`)
      }
      manifestModel = resolvedManifestModel
    } catch (error) {
      return this.setTransientStatus(model, {
        state: 'failed',
        source: null,
        path: null,
        progress: null,
        error: error instanceof Error ? error.message : 'Model manifest is unavailable'
      })
    }

    await mkdir(this.getModelCacheDir(), { recursive: true })
    const tempPath = join(this.getModelCacheDir(), `${manifestModel.fileName}.download`)
    await rm(tempPath, { force: true })

    const downloading = this.setTransientStatus(model, {
      state: 'downloading',
      source: 'userData',
      path: null,
      expectedSha256: manifestModel.sha256,
      progress: { receivedBytes: 0, totalBytes: manifestModel.sizeBytes, percent: 0 }
    })

    try {
      await this.downloadToFile(model, manifestModel, tempPath)
      this.setTransientStatus(model, {
        ...downloading,
        state: 'verifying',
        progress: null,
        updatedAt: now()
      })
      const actualSha256 = await sha256File(tempPath)
      if (actualSha256 !== manifestModel.sha256) {
        throw new Error('Downloaded model checksum did not match the manifest')
      }
      const fileStats = await stat(tempPath)
      await rm(this.getModelPath(model), { force: true })
      await rename(tempPath, this.getModelPath(model))
      const metadata = await readMetadata(this.getModelMetadataPath())
      metadata.models[model] = {
        sha256: manifestModel.sha256,
        sizeBytes: fileStats.size,
        downloadedAt: now(),
        manifestUrl: this.getManifestUrl()
      }
      await writeMetadata(this.getModelMetadataPath(), metadata)
      this.transientStatuses.delete(model)
      const ready = await this.getStatus(model)
      this.emitStatus(ready)
      return ready
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => undefined)
      if ((error as Error).message === 'cancelled') {
        return this.setTransientStatus(model, {
          state: 'cancelled',
          source: null,
          path: null,
          progress: null,
          error: 'Download cancelled'
        })
      }
      return this.setTransientStatus(model, {
        state: 'failed',
        source: null,
        path: null,
        progress: null,
        error: error instanceof Error ? error.message : 'Model download failed'
      })
    } finally {
      this.activeDownloads.delete(model)
    }
  }

  cancelDownload(model: MeetingTranscriptionModel): MeetingModelStatus {
    const activeDownload = this.activeDownloads.get(model)
    if (activeDownload) {
      activeDownload.request.destroy(new Error('cancelled'))
      void rm(activeDownload.tempPath, { force: true }).catch(() => undefined)
    }
    return this.setTransientStatus(model, {
      state: 'cancelled',
      source: null,
      path: null,
      progress: null,
      error: 'Download cancelled'
    })
  }

  async remove(model: MeetingTranscriptionModel): Promise<MeetingModelStatus> {
    const current = await this.getStatus(model)
    if (current.source !== 'userData' || !current.path) {
      throw new Error('Only app-downloaded models can be removed')
    }

    this.setTransientStatus(model, {
      state: 'removing',
      source: 'userData',
      path: current.path,
      removable: false
    })
    await rm(current.path, { force: true })
    const metadata = await readMetadata(this.getModelMetadataPath())
    delete metadata.models[model]
    await writeMetadata(this.getModelMetadataPath(), metadata)
    this.transientStatuses.delete(model)
    const next = await this.getStatus(model)
    this.emitStatus(next)
    return next
  }

  async openModelDirectory(): Promise<void> {
    await mkdir(this.getModelCacheDir(), { recursive: true })
    const openPath = this.options.openPath ?? shell.openPath
    await openPath(this.getModelCacheDir())
  }

  private getUserDataPath(): string {
    return this.options.userDataPath ?? app.getPath('userData')
  }

  private getModelCacheDir(): string {
    return join(this.getUserDataPath(), MODEL_CACHE_FOLDER)
  }

  private getModelMetadataPath(): string {
    return join(this.getModelCacheDir(), MODEL_METADATA_FILE)
  }

  private getModelPath(model: MeetingTranscriptionModel): string {
    return join(this.getModelCacheDir(), getMeetingModelCatalogItem(model).fileName)
  }

  private getManifestUrl(): string {
    return (
      this.options.manifestUrl ??
      process.env.MAEKNOTE_MEETING_NOTES_MODEL_MANIFEST_URL ??
      MEETING_NOTES_MODEL_MANIFEST_URL
    )
  }

  private getResourceRoots(): string[] {
    return this.options.resourceRoots ?? getResourceRoots()
  }

  private downloadToFile(
    model: MeetingTranscriptionModel,
    manifestModel: MeetingModelManifestItem,
    tempPath: string
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const client = manifestModel.downloadUrl.startsWith('https:') ? getSecure : get
      const request = client(manifestModel.downloadUrl, (response) => {
        if (
          response.statusCode &&
          response.statusCode >= 300 &&
          response.statusCode < 400 &&
          response.headers.location
        ) {
          response.resume()
          const redirectedModel = {
            ...manifestModel,
            downloadUrl: new URL(response.headers.location, manifestModel.downloadUrl).toString()
          }
          this.activeDownloads.delete(model)
          this.downloadToFile(model, redirectedModel, tempPath).then(resolve, reject)
          return
        }
        if (response.statusCode !== 200) {
          response.resume()
          reject(new Error(`Model download failed with HTTP ${response.statusCode ?? 'unknown'}`))
          return
        }

        const totalBytes = Number(response.headers['content-length']) || manifestModel.sizeBytes
        let receivedBytes = 0
        const output = createWriteStream(tempPath, { flags: 'w' })
        response.on('data', (chunk: Buffer) => {
          receivedBytes += chunk.byteLength
          const progress: MeetingModelDownloadProgress = {
            receivedBytes,
            totalBytes,
            percent: totalBytes > 0 ? Math.min(100, (receivedBytes / totalBytes) * 100) : null
          }
          this.setTransientStatus(model, {
            state: 'downloading',
            source: 'userData',
            path: null,
            expectedSha256: manifestModel.sha256,
            progress
          })
        })
        response.pipe(output)
        output.on('finish', () => {
          output.close(() => resolve())
        })
        output.on('error', reject)
      })
      request.on('error', reject)
      request.end()
      this.activeDownloads.set(model, { request, tempPath })
    })
  }

  private setTransientStatus(
    model: MeetingTranscriptionModel,
    patch: Partial<MeetingModelStatus>
  ): MeetingModelStatus {
    const status = createStatus(getMeetingModelCatalogItem(model), {
      ...patch,
      updatedAt: now()
    })
    this.transientStatuses.set(model, status)
    this.emitStatus(status)
    return status
  }

  private emitStatus(status: MeetingModelStatus): void {
    this.emit('status-changed', status)
  }
}

export const meetingNotesModelManager = new MeetingNotesModelManager()
