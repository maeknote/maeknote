import { inflateRawSync } from 'node:zlib'
import { XLSX_PREVIEW_LIMITS as LIMITS } from '../../../shared/xlsxPreview'

/** Validate real decompressed sizes before SheetJS can allocate an unbounded ZIP entry. */
export function validateXlsxArchive(bytes: Uint8Array): void {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (data.length > LIMITS.sourceBytes)
    throw new Error('Spreadsheet exceeds the source byte limit.')
  let end = -1
  for (let offset = data.length - 22; offset >= Math.max(0, data.length - 65557); offset--) {
    if (
      data.readUInt32LE(offset) === 0x06054b50 &&
      offset + 22 + data.readUInt16LE(offset + 20) === data.length
    ) {
      end = offset
      break
    }
  }
  if (end < 0) throw new Error('Unsupported or damaged spreadsheet ZIP archive.')
  const count = data.readUInt16LE(end + 10)
  const directorySize = data.readUInt32LE(end + 12)
  const directoryStart = data.readUInt32LE(end + 16)
  if (
    data.readUInt16LE(end + 4) ||
    data.readUInt16LE(end + 6) ||
    count !== data.readUInt16LE(end + 8) ||
    count > LIMITS.entries ||
    directoryStart + directorySize !== end
  ) {
    throw new Error('Spreadsheet archive exceeds supported ZIP limits.')
  }
  let position = directoryStart
  let expanded = 0
  let cellCount = 0
  const names = new Set<string>()
  const ranges: Array<[number, number]> = []
  for (let index = 0; index < count; index++) {
    if (position + 46 > end || data.readUInt32LE(position) !== 0x02014b50)
      throw new Error('Damaged spreadsheet directory.')
    const flags = data.readUInt16LE(position + 8)
    const method = data.readUInt16LE(position + 10)
    const compressedSize = data.readUInt32LE(position + 20)
    const size = data.readUInt32LE(position + 24)
    const nameLength = data.readUInt16LE(position + 28)
    const extraLength = data.readUInt16LE(position + 30)
    const commentLength = data.readUInt16LE(position + 32)
    const local = data.readUInt32LE(position + 42)
    const next = position + 46 + nameLength + extraLength + commentLength
    if (
      next > end ||
      flags & 1 ||
      (method !== 0 && method !== 8) ||
      size > LIMITS.entryBytes ||
      compressedSize > LIMITS.sourceBytes ||
      local + 30 > directoryStart
    )
      throw new Error('Spreadsheet archive entry exceeds supported limits.')
    expanded += size
    if (expanded > LIMITS.expandedBytes)
      throw new Error('Spreadsheet exceeds the expanded byte limit.')
    const name = data.subarray(position + 46, position + 46 + nameLength).toString('utf8')
    if (names.has(name)) throw new Error('Duplicate spreadsheet archive entry.')
    names.add(name)
    if (
      data.readUInt32LE(local) !== 0x04034b50 ||
      data.readUInt16LE(local + 8) !== method ||
      data.readUInt16LE(local + 6) !== flags
    )
      throw new Error('Damaged spreadsheet entry header.')
    const localNameLength = data.readUInt16LE(local + 26)
    const start = local + 30 + localNameLength + data.readUInt16LE(local + 28)
    if (
      start + compressedSize > directoryStart ||
      !data
        .subarray(local + 30, local + 30 + localNameLength)
        .equals(data.subarray(position + 46, position + 46 + nameLength))
    )
      throw new Error('Damaged spreadsheet entry bounds.')
    const localCompressed = data.readUInt32LE(local + 18)
    const localSize = data.readUInt32LE(local + 22)
    if (
      flags & 8
        ? (localCompressed !== 0 && localCompressed !== compressedSize) ||
          (localSize !== 0 && localSize !== size)
        : localCompressed !== compressedSize || localSize !== size
    )
      throw new Error('Conflicting spreadsheet entry sizes.')
    let entryEnd = start + compressedSize
    if (flags & 8) {
      if (entryEnd + 12 > directoryStart) throw new Error('Damaged spreadsheet data descriptor.')
      if (data.readUInt32LE(entryEnd) === 0x08074b50) entryEnd += 4
      if (
        entryEnd + 12 > directoryStart ||
        data.readUInt32LE(entryEnd + 4) !== compressedSize ||
        data.readUInt32LE(entryEnd + 8) !== size
      )
        throw new Error('Conflicting spreadsheet data descriptor.')
      entryEnd += 12
    }
    ranges.push([local, entryEnd])
    const compressed = data.subarray(start, start + compressedSize)
    const output =
      method === 8 ? inflateRawSync(compressed, { maxOutputLength: Math.max(1, size) }) : compressed
    if (output.length !== size)
      throw new Error('Spreadsheet entry size does not match its directory.')
    if (/^xl\/worksheets\/[^/]+\.xml$/.test(name)) {
      const xml = output.toString('utf8')
      const cellPattern = /<(?:[A-Za-z_][\w.-]*:)?c(?=[\s/>])/g
      while (cellPattern.exec(xml)) {
        if (++cellCount > LIMITS.archiveCells)
          throw new Error('Spreadsheet exceeds the archive cell limit.')
      }
    }
    position = next
  }
  ranges.sort((a, b) => a[0] - b[0])
  if (
    ranges.some((range, index) => range[0] !== (index ? ranges[index - 1][1] : 0)) ||
    ranges[ranges.length - 1]?.[1] !== directoryStart ||
    position !== end ||
    !names.has('[Content_Types].xml')
  )
    throw new Error('Unsupported spreadsheet archive layout.')
}
