import { useFavoritesStore } from '../stores/favoritesStore'
import { useFolderAppearanceStore } from '../stores/folderAppearanceStore'
import { useHeadingCollapseStore } from '../../editor/stores/headingCollapseStore'
import type { FileUndoMetadata } from './fileUndoOps'

export function captureUndoMetadata(path: string): FileUndoMetadata {
  const favorites = useFavoritesStore.getState()
  const appearance = useFolderAppearanceStore.getState()
  const root = favorites.workspacePath
  const under = (absolute: string): boolean => absolute === path || absolute.startsWith(`${path}/`)
  return {
    favorites: root
      ? favorites.items.flatMap((item, index) => {
          const absolute = `${root}/${item}`
          return under(absolute)
            ? [
                {
                  path: absolute,
                  before: favorites.items[index + 1]
                    ? `${root}/${favorites.items[index + 1]}`
                    : null
                }
              ]
            : []
        })
      : [],
    appearances: Object.entries(appearance.folders).flatMap(([relative, value]) => {
      const absolute = `${appearance.workspacePath}/${relative}`
      return under(absolute) ? [{ path: absolute, value }] : []
    }),
    headings: Object.fromEntries(
      Object.entries(useHeadingCollapseStore.getState().collapsedByPath).filter(([absolute]) =>
        under(absolute)
      )
    )
  }
}
export async function restoreUndoMetadata(metadata: FileUndoMetadata | undefined): Promise<void> {
  if (!metadata) return
  for (const favorite of [...metadata.favorites].reverse())
    await useFavoritesStore.getState().insert([favorite.path], favorite.before)
  for (const appearance of metadata.appearances)
    await useFolderAppearanceStore.getState().setAppearance(appearance.path, appearance.value)
  for (const [path, keys] of Object.entries(metadata.headings))
    useHeadingCollapseStore.getState().setCollapsed(path, keys)
}
