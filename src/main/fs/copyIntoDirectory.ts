import { constants } from 'node:fs'
import { copyFile, cp, mkdir, readdir, realpath, stat } from 'node:fs/promises'
import { basename, extname, join, relative, sep } from 'node:path'

const queues = new Map<string, Promise<string>>()
// Requests join their destination queue in call order. Without this, the
// request whose realpath resolves first would take " copy" ahead of an
// earlier request.
let admission: Promise<unknown> = Promise.resolve()

/** Native imports retain nested paths and empty folders. Never overwrite a collision. */
export async function copyIntoDirectory(
  source: string,
  destination: string,
  duplicate: boolean,
  guard?: { prepare: () => Promise<void>; path: (path: string) => void }
): Promise<string> {
  const admitted = admission.then(() => enqueueCopy(source, destination, duplicate, guard))
  admission = admitted.catch(() => undefined)
  const { task, destinationReal } = await admitted
  try {
    return await task
  } finally {
    if (queues.get(destinationReal) === task) queues.delete(destinationReal)
  }
}

async function enqueueCopy(
  source: string,
  destination: string,
  duplicate: boolean,
  guard?: { prepare: () => Promise<void>; path: (path: string) => void }
): Promise<{ task: Promise<string>; destinationReal: string }> {
  const [sourceReal, destinationReal] = await Promise.all([realpath(source), realpath(destination)])
  const info = await stat(sourceReal)
  const rel = relative(sourceReal, destinationReal)
  if (
    info.isDirectory() &&
    (rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !rel.startsWith(sep)))
  )
    throw new Error('Cannot copy a folder into itself')
  const previous = queues.get(destinationReal) ?? Promise.resolve()
  const task = previous
    .catch(() => undefined)
    .then(async () => {
      await guard?.prepare()
      guard?.path(sourceReal)
      guard?.path(destinationReal)
      const name = basename(source)
      const extension = info.isDirectory() ? '' : extname(name)
      const stem = extension ? name.slice(0, -extension.length) : name
      for (let attempt = 1; attempt <= 999; attempt++) {
        const suffix = duplicate
          ? ` copy${attempt === 1 ? '' : ` ${attempt}`}`
          : attempt === 1
            ? ''
            : ` ${attempt}`
        const target = join(destinationReal, `${stem}${suffix}${extension}`)
        guard?.path(target)
        try {
          if (info.isDirectory()) {
            // Reserve the top folder before recursive copying; only this operation owns it.
            await mkdir(target)
          } else await copyFile(sourceReal, target, constants.COPYFILE_EXCL)
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
          throw error
        }
        // Entry by entry, because newer Node versions refuse to copy a folder into one that
        // exists, even the empty one reserved above.
        if (info.isDirectory())
          for (const entry of await readdir(sourceReal))
            await cp(join(sourceReal, entry), join(target, entry), {
              recursive: true,
              force: false,
              errorOnExist: true,
              filter: (src, dest) => {
                guard?.path(src)
                guard?.path(dest)
                return true
              }
            })
        return join(destination, `${stem}${suffix}${extension}`)
      }
      throw new Error('Too many name conflicts in destination folder')
    })
  queues.set(destinationReal, task)
  return { task, destinationReal }
}
