import { useWorkspaceStore } from '../../explorer/stores/workspaceStore'
import { useTabStore } from '../stores/tabStore'
import { getTabSavePath } from '../utils/frontmatter'
import { previewDiskStats, syncTabFromDisk } from './externalFileSync'

const pending = new Set<string>()
export function visibleDiskCheckTabIds(): string[] {
  const state = useTabStore.getState()
  return [
    ...new Set(
      [state.activeTabId, ...state.splitPanes.map((pane) => pane.activeTabId)].filter(
        (id): id is string => id !== null
      )
    )
  ]
}

/** One stat per visible file, with no overlapping checks on the same path. */
export async function checkOpenTabsFromDisk(disposed: () => boolean = () => false): Promise<void> {
  const root = useWorkspaceStore.getState().rootPath
  const ids = visibleDiskCheckTabIds()
  const tabs = useTabStore
    .getState()
    .tabs.filter(
      (tab) =>
        ids.includes(tab.id) &&
        ['editor', 'preview', 'blocked'].includes(tab.viewKind) &&
        !pending.has(getTabSavePath(tab))
    )
  if (!tabs.length) return
  const paths = tabs.map(getTabSavePath)
  paths.forEach((path) => pending.add(path))
  try {
    const stats = await window.api.statBatch(paths)
    if (disposed() || useWorkspaceStore.getState().rootPath !== root) return
    await Promise.all(
      tabs.map(async (tab, index) => {
        const path = paths[index]
        const current = useTabStore
          .getState()
          .tabs.find((t) => t.sessionId === tab.sessionId && getTabSavePath(t) === path)
        if (!current) return
        const disk = stats[index]
        const baseline =
          current.viewKind === 'preview' ? previewDiskStats.get(path) : current.diskBaseline
        if (!disk) return
        if (baseline && baseline.mtimeMs === disk.mtimeMs && baseline.size === disk.size) return
        if (
          current.viewKind === 'preview' &&
          (!baseline || !('nonce' in baseline) || baseline.nonce !== current.previewNonce)
        )
          return
        await syncTabFromDisk(path, 'check')
      })
    )
  } finally {
    paths.forEach((path) => pending.delete(path))
  }
}
