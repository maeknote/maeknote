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
  let name = 'Untitled.md'
  let counter = 1
  while (existingNames.has(name)) {
    name = `Untitled ${counter}.md`
    counter++
  }

  const filePath = targetDir + '/' + name
  const parentName = targetDir === rootPath ? '' : (targetDir.split('/').pop() ?? '')
  const result = await window.api.writeFile(filePath, '')
  if (result.success) {
    useTabStore.getState().openTab(filePath, name, parentName, createEmptyTabOpenPayload(), false)
  }
}
