import { BrowserWindow } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { canonicalPath } from './paths'

const exporters = new Map<number, string>()
const filter = z.object({
  mode: z.enum(['value', 'contains']),
  text: z.string().max(20000),
  values: z.array(z.string().max(20000)).max(10000).optional()
})
const view = z
  .object({
    header: z.boolean(),
    frozenRows: z.number().int().nonnegative(),
    frozenColumns: z.number().int().nonnegative(),
    widths: z.record(z.string(), z.number().nonnegative().max(10000)),
    filters: z.record(z.string(), filter)
  })
  .partial()
const state = z.record(z.string(), z.string())

export function validateCsvViews(input: unknown): Record<string, string> {
  const parsed = state.safeParse(input)
  if (!parsed.success) return {}
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(parsed.data).slice(0, 2000)) {
    if (!key.startsWith('csv-view:') || value.length > 200000) continue
    try {
      const valid = view.safeParse(JSON.parse(value))
      if (valid.success) result[key] = JSON.stringify(valid.data)
    } catch {
      /* Ignore invalid view preferences, never import permissions. */
    }
  }
  return result
}

export function isLegacyUiFile(owner: number, url: string): boolean {
  const root = exporters.get(owner)
  if (!root) return false
  try {
    return canonicalPath(fileURLToPath(url)) === join(root, 'index.html')
  } catch {
    return false
  }
}

/** One-time export uses no preload, Node access or IPC authority. */
export async function migrateLegacyCsvViews(
  appData: string,
  bundle: string
): Promise<Record<string, string>> {
  const record = join(appData, '.maek', 'legacy-csv-views.json')
  if (existsSync(record)) {
    try {
      return validateCsvViews(JSON.parse(readFileSync(record, 'utf8')))
    } catch {
      return {}
    }
  }
  const window = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true }
  })
  exporters.set(window.webContents.id, canonicalPath(bundle))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  try {
    await window.loadFile(join(bundle, 'index.html'))
    const exported: unknown = await window.webContents.executeJavaScript(
      `Object.fromEntries(Object.keys(localStorage).filter(key => key.startsWith('csv-view:')).slice(0, 2000).map(key => [key, localStorage.getItem(key)]))`
    )
    const values = validateCsvViews(exported)
    mkdirSync(dirname(record), { recursive: true, mode: 0o700 })
    writeFileSync(`${record}.tmp`, JSON.stringify(values), { mode: 0o600 })
    renameSync(`${record}.tmp`, record)
    return values
  } finally {
    exporters.delete(window.webContents.id)
    window.destroy()
  }
}
