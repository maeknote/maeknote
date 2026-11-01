import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** Read bundled directories through Electron's ASAR-aware APIs. fs.cp uses native opendir. */
export async function copyBundledDirectory(source: string, destination: string): Promise<void> {
  await mkdir(destination)
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const input = join(source, entry.name)
    const output = join(destination, entry.name)
    if (entry.isDirectory()) await copyBundledDirectory(input, output)
    else if (entry.isFile()) await writeFile(output, await readFile(input), { flag: 'wx' })
    else throw new Error('Unsupported entry in bundled directory')
  }
}
