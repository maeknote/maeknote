// Synthetic fixtures for scripts/resize-performance.mjs.
//
// Everything is generated into a temporary folder so measurements never touch
// a real workspace. Generation is deterministic: the same options always
// produce the same bytes, so runs on different revisions see equal content.

import { mkdir, writeFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import JSZip from 'jszip'
import * as XLSX from 'xlsx'

/** Page sizes in PDF points (1/72 in). Mixed decks rotate through these. */
const PAGE_SIZES = {
  letter: [612, 792],
  a4: [595, 842],
  landscape: [842, 595],
  tall: [420, 1190]
}

function pdfString(text) {
  return `(${text.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)')})`
}

function pageContent(pageNumber, width, height) {
  const lines = [
    'BT',
    '/F1 28 Tf',
    `56 ${height - 80} Td`,
    `${pdfString(`Page ${pageNumber}`)} Tj`,
    'ET'
  ]
  // A few lines of selectable text so the text layer has real work to do.
  for (let line = 0; line < 12; line += 1) {
    const y = height - 140 - line * 22
    if (y < 60) break
    lines.push(
      'BT',
      '/F1 12 Tf',
      `56 ${y} Td`,
      `${pdfString(`Line ${line + 1} of page ${pageNumber}: resize and memory fixture text.`)} Tj`,
      'ET'
    )
  }
  // A vector frame touching the page edges keeps the full canvas painted.
  lines.push('0.2 0.4 0.8 RG', '4 w', `8 8 ${width - 16} ${height - 16} re S`)
  return lines.join('\n')
}

/**
 * Build a minimal valid PDF (uncompressed, standard Helvetica font).
 * `sizes` is the list of [width, height] pairs, one per page.
 */
export function buildPdf(sizes) {
  const objects = []
  const add = (body) => {
    objects.push(body)
    return objects.length
  }
  const catalog = add(null)
  const pages = add(null)
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  const kids = []
  sizes.forEach(([width, height], index) => {
    const content = pageContent(index + 1, width, height)
    const stream = add(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`)
    kids.push(
      add(
        `<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 ${width} ${height}] ` +
          `/Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${stream} 0 R >>`
      )
    )
  })
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R >>`
  objects[pages - 1] =
    `<< /Type /Pages /Kids [${kids.map((id) => `${id} 0 R`).join(' ')}] /Count ${kids.length} >>`

  let output = '%PDF-1.4\n'
  const offsets = []
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(output))
    output += `${index + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = Buffer.byteLength(output)
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) output += `${String(offset).padStart(10, '0')} 00000 n \n`
  output += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(output, 'latin1')
}

export function pdfPageSizes(kind, count) {
  if (kind === 'huge') return Array.from({ length: count }, () => [3000, 3000])
  if (kind === 'mixed') {
    const order = [PAGE_SIZES.letter, PAGE_SIZES.a4, PAGE_SIZES.landscape, PAGE_SIZES.tall]
    return Array.from({ length: count }, (_, index) => order[index % order.length])
  }
  return Array.from({ length: count }, () => PAGE_SIZES.letter)
}

/** Markdown with many headings, paragraphs, and one table every 25 headings. */
export function buildHeadingsDocument(headingCount) {
  const parts = ['# Heading fixture', '']
  for (let index = 1; index <= headingCount; index += 1) {
    const level = index % 3 === 1 ? 1 : index % 3 === 2 ? 2 : 3
    parts.push(`${'#'.repeat(level)} Section ${index}`, '')
    parts.push(
      `Paragraph ${index}. This text keeps the section tall enough that headings land on different screen positions while the window is resized.`,
      ''
    )
    if (index % 25 === 0) {
      parts.push('| Name | Value | Note |', '| --- | --- | --- |')
      for (let row = 1; row <= 3; row += 1)
        parts.push(`| Row ${row} | ${index * row} | Table ${index} |`)
      parts.push('')
    }
  }
  return parts.join('\n')
}

export const SHORT_DOCUMENT = '# Short note\n\nA short document used for resize measurements.\n'

/** Solid-color PNG: tiny on disk, `width × height × 4` bytes once decoded. */
export function buildPng(width, height, rgb = [59, 130, 246]) {
  const row = Buffer.alloc(1 + width * 3)
  for (let x = 0; x < width; x += 1) row.set(rgb, 1 + x * 3)
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (buffer) => {
    let c = 0xffffffff
    for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const sum = Buffer.alloc(4)
    sum.writeUInt32BE(crc(body))
    return Buffer.concat([length, body, sum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8) // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

async function buildDocx() {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
  )
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
  )
  const paragraphs = Array.from(
    { length: 40 },
    (_, index) => `<w:p><w:r><w:t>Docx fixture paragraph ${index + 1}.</w:t></w:r></w:p>`
  ).join('')
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}</w:body></w:document>`
  )
  return zip.generateAsync({ type: 'nodebuffer' })
}

async function buildPptx() {
  const zip = new JSZip()
  const slides = 3
  zip.file(
    'ppt/presentation.xml',
    `<?xml version="1.0" encoding="UTF-8"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst>${Array.from({ length: slides }, (_, index) => `<p:sldId id="${256 + index}" r:id="rId${index + 1}"/>`).join('')}</p:sldIdLst><p:sldSz cx="9144000" cy="5143500"/></p:presentation>`
  )
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${Array.from({ length: slides }, (_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${index + 1}.xml"/>`).join('')}</Relationships>`
  )
  for (let index = 1; index <= slides; index += 1)
    zip.file(
      `ppt/slides/slide${index}.xml`,
      `<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:spPr><a:xfrm><a:off x="457200" y="457200"/><a:ext cx="8229600" cy="914400"/></a:xfrm></p:spPr><p:txBody><a:p><a:r><a:t>Slide ${index} title</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
    )
  return zip.generateAsync({ type: 'nodebuffer' })
}

function buildXlsx() {
  const sheet = XLSX.utils.aoa_to_sheet([
    ['Name', 'Value'],
    ...Array.from({ length: 50 }, (_, index) => [`Row ${index + 1}`, index * 3])
  ])
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, sheet, 'Data')
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
}

/** Fixture documents placed at the workspace root, sorted ahead of the bulk folders. */
export const FIXTURE_FILES = {
  short: '000-short.md',
  headings: '000-headings-300.md',
  second: '000-second.md',
  pdf10: '000-pdf-10.pdf',
  pdf100: '000-pdf-100.pdf',
  pdf300: '000-pdf-300.pdf',
  pdfMixed: '000-pdf-mixed-40.pdf',
  pdfHuge: '000-pdf-huge-10.pdf',
  image: '000-image.svg',
  docx: '000-doc.docx',
  xlsx: '000-sheet.xlsx',
  pptx: '000-deck.pptx',
  csv: '000-table.csv',
  broken: '000-broken.pdf',
  /** 4000×4000 PNGs: each decodes to ~64 MB, enough to cross the retained byte budget. */
  bigImages: ['000-big-1.png', '000-big-2.png', '000-big-3.png', '000-big-4.png', '000-big-5.png']
}

/**
 * Create a workspace with `fileCount` bulk Markdown files spread over nested
 * folders plus the fixture documents. Reuses an existing complete folder.
 */
export async function ensureWorkspace(baseDir, fileCount) {
  const root = join(baseDir, `workspace-${fileCount}`)
  // Bump when fixture contents change so stale folders are regenerated.
  const marker = join(root, '.fixture-complete-v2')
  if (existsSync(marker)) return root
  await rm(root, { recursive: true, force: true })
  await mkdir(root, { recursive: true })

  const perFolder = 50
  const folders = Math.ceil(fileCount / perFolder)
  for (let folder = 0; folder < folders; folder += 1) {
    // Two levels: group-XX/folder-YYYY
    const group = `group-${String(Math.floor(folder / 20)).padStart(2, '0')}`
    const dir = join(root, group, `folder-${String(folder).padStart(4, '0')}`)
    await mkdir(dir, { recursive: true })
    const writes = []
    for (let file = 0; file < perFolder; file += 1) {
      const index = folder * perFolder + file
      if (index >= fileCount) break
      writes.push(
        writeFile(join(dir, `note-${String(index).padStart(5, '0')}.md`), `# Note ${index}\n`)
      )
    }
    await Promise.all(writes)
  }

  await writeFile(join(root, FIXTURE_FILES.short), SHORT_DOCUMENT)
  await writeFile(join(root, FIXTURE_FILES.second), '# Second note\n\nSplit pane companion.\n')
  await writeFile(join(root, FIXTURE_FILES.headings), buildHeadingsDocument(300))
  await writeFile(join(root, FIXTURE_FILES.pdf10), buildPdf(pdfPageSizes('letter', 10)))
  await writeFile(join(root, FIXTURE_FILES.pdf100), buildPdf(pdfPageSizes('letter', 100)))
  await writeFile(join(root, FIXTURE_FILES.pdf300), buildPdf(pdfPageSizes('letter', 300)))
  await writeFile(join(root, FIXTURE_FILES.pdfMixed), buildPdf(pdfPageSizes('mixed', 40)))
  // Small file, large render memory: 3000pt square pages.
  await writeFile(join(root, FIXTURE_FILES.pdfHuge), buildPdf(pdfPageSizes('huge', 10)))
  await writeFile(
    join(root, FIXTURE_FILES.image),
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#3b82f6"/></svg>'
  )
  await writeFile(join(root, FIXTURE_FILES.docx), await buildDocx())
  await writeFile(join(root, FIXTURE_FILES.pptx), await buildPptx())
  await writeFile(join(root, FIXTURE_FILES.xlsx), buildXlsx())
  await writeFile(
    join(root, FIXTURE_FILES.csv),
    ['Name,Value', ...Array.from({ length: 20 }, (_, index) => `Row ${index + 1},${index}`)].join(
      '\n'
    ) + '\n'
  )
  await writeFile(join(root, FIXTURE_FILES.broken), '%PDF-1.4\nnot a real pdf\n')
  const colors = [
    [239, 68, 68],
    [34, 197, 94],
    [59, 130, 246],
    [234, 179, 8],
    [168, 85, 247]
  ]
  for (const [index, name] of FIXTURE_FILES.bigImages.entries())
    await writeFile(join(root, name), buildPng(4000, 4000, colors[index]))
  await writeFile(marker, new Date(0).toISOString())
  return root
}
