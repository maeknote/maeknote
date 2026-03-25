const standardFontAssetUrls = import.meta.glob('/node_modules/pdfjs-dist/standard_fonts/*', {
  eager: true,
  import: 'default',
  query: '?url',
}) as Record<string, string>

const cMapAssetUrls = import.meta.glob('/node_modules/pdfjs-dist/cmaps/*', {
  eager: true,
  import: 'default',
  query: '?url',
}) as Record<string, string>

const wasmAssetUrls = import.meta.glob('/node_modules/pdfjs-dist/wasm/*', {
  eager: true,
  import: 'default',
  query: '?url',
}) as Record<string, string>

function createAssetMap(assetUrls: Record<string, string>): Map<string, string> {
  return new Map(
    Object.entries(assetUrls)
      .map(([path, url]) => {
        const name = path.split('/').pop()
        return name ? ([name, url] as const) : null
      })
      .filter((entry): entry is readonly [string, string] => entry !== null)
  )
}

const standardFontAssets = createAssetMap(standardFontAssetUrls)
const cMapAssets = createAssetMap(cMapAssetUrls)
const wasmAssets = createAssetMap(wasmAssetUrls)

async function fetchAssetBytes(assetMap: Map<string, string>, filename: string, label: string): Promise<Uint8Array> {
  const url = assetMap.get(filename)
  if (!url) {
    throw new Error(`Missing bundled ${label} asset: ${filename}`)
  }

  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Unable to load ${label} asset: ${filename}`)
  }

  return new Uint8Array(await response.arrayBuffer())
}

export class BundledCMapReaderFactory {
  readonly isCompressed: boolean

  constructor({ isCompressed = true }: { baseUrl?: string | null; isCompressed?: boolean } = {}) {
    this.isCompressed = isCompressed
  }

  async fetch({ name }: { name: string }): Promise<{ cMapData: Uint8Array; isCompressed: boolean }> {
    const filename = this.isCompressed ? `${name}.bcmap` : name
    return {
      cMapData: await fetchAssetBytes(cMapAssets, filename, 'cMap'),
      isCompressed: this.isCompressed,
    }
  }
}

export class BundledStandardFontDataFactory {
  constructor(_options: { baseUrl?: string | null } = {}) {}

  async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
    return fetchAssetBytes(standardFontAssets, filename, 'standard font')
  }
}

export class BundledWasmFactory {
  constructor(_options: { baseUrl?: string | null } = {}) {}

  async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
    return fetchAssetBytes(wasmAssets, filename, 'wasm')
  }
}
