import { useWorkspaceStore } from '../../explorer/stores/workspaceStore'
import { useTabStore } from '../stores/tabStore'
import { resolveCreateTargetDir } from '../../explorer/utils/createTargetDir'
import { createEmptyTabOpenPayload } from './frontmatter'

export async function createNewNote(): Promise<void> {
  const { rootPath, files, createContextDir } = useWorkspaceStore.getState()
  const targetDir = resolveCreateTargetDir({ rootPath, files, createContextDir })
  if (!targetDir || !rootPath) return

  const existingNames = new Set(
    files.filter((file) => !file.isDir && file.parent === targetDir).map((file) => file.name)
  )
  const parentName = targetDir === rootPath ? '' : (targetDir.split('/').pop() ?? '')

  // The tree snapshot can lag behind the disk; create-only never clobbers a
  // file it did not know about, and the next free name is tried instead.
  let counter = 0
  for (let attempt = 0; attempt < 100; attempt++) {
    let name = counter === 0 ? 'Untitled.md' : `Untitled ${counter}.md`
    while (existingNames.has(name)) {
      counter++
      name = `Untitled ${counter}.md`
    }
    const filePath = targetDir + '/' + name
    const result = await window.api.writeFile(filePath, '', { createOnly: true })
    if (result.success) {
      useTabStore
        .getState()
        .openTab(
          filePath,
          name,
          parentName,
          { ...createEmptyTabOpenPayload(), diskBaseline: result.baseline },
          false
        )
      return
    }
    if (result.code !== 'EXISTS') return
    existingNames.add(name)
  }
}
