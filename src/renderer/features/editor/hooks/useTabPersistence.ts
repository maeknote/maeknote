import { useEffect, useRef } from 'react'
import { useWorkspaceStore } from '../../explorer'
import { createTabSessionId, useTabStore } from '../stores/tabStore'
import {
  flushHeadingCollapseState,
  loadHeadingCollapseState,
  useHeadingCollapseStore
} from '../stores/headingCollapseStore'
import { resolveTabOpenPayload } from '../utils/openFileTab'
import { createBlockedTabOpenPayload, createDatabaseTabOpenPayload } from '../utils/readFileView'
import { MARKDOWN_LIMITS } from '@shared/documentAdmission'
import { isTabSessionOwner, setTabSessionRole } from './tabSessionRole'
import type { DatabaseMeta, PersistedTab } from '@shared/types'
import type { TabItem, TabOpenPayload } from '../types'
import { useWorkspaceOpenStore } from '../../explorer/stores/workspaceOpenStore'

/** Absolute paths of registered database folders in the current workspace. */
function databaseAbsolutePaths(rootPath: string, databases: DatabaseMeta[]): Set<string> {
  const set = new Set<string>()
  for (const db of databases) {
    const normalized = db.folderPath.split('/').filter(Boolean).join('/')
    set.add(normalized ? `${rootPath}/${normalized}` : rootPath)
  }
  return set
}

/**
 * Resolve the open-payload for a persisted tab.
 *
 * Database tabs cannot be rehydrated via `FILE_GET_VIEW_KIND` because that IPC
 * rejects non-file paths, so we short-circuit and build the database payload
 * directly. `viewKind` was added to `PersistedTab` after initial release — for
 * sessions saved before that, we fall back to matching the tab path against the
 * workspace's registered database folders.
 */
const LEGACY_VIEW_KINDS = new Set(['meeting', 'workspace-settings'])

async function resolvePersistedTabPayload(
  tab: PersistedTab,
  databasePaths: Set<string>
): Promise<TabOpenPayload | null> {
  const isDatabase = tab.viewKind === 'database' || databasePaths.has(tab.id)
  if (isDatabase) return createDatabaseTabOpenPayload()
  // Meeting and settings-folder tabs from older sessions no longer have a viewer.
  if (LEGACY_VIEW_KINDS.has(tab.viewKind ?? '')) return null
  return resolveTabOpenPayload(tab.id)
}

const DEBOUNCE_MS = 1_000

/**
 * Persists tab session to .maek/tabs.json and restores on workspace load.
 *
 * Restore: subscribes to workspace rootPath; when set, queries the window's
 * tab-session role for that workspace, then loads tabs.json and reopens tabs
 * regardless of role. Save: only fires when this window is the owner for the
 * current workspace. Owner promotion (when a previous owner closes) is
 * received via `onTabSessionRoleChanged`, which triggers an immediate save.
 */
export function useTabPersistence(): void {
  const lastNonEmptyRootRef = useRef<string | null>(null)
  const isRestoringRef = useRef(false)
  const restoreSeqRef = useRef(0)

  // --- Save logic ---
  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null

    function saveNow(): void {
      const rootPath = useWorkspaceStore.getState().rootPath
      if (!rootPath || isRestoringRef.current) return
      if (!isTabSessionOwner(rootPath)) return

      const snapshot = useTabStore.getState().getSessionSnapshot()
      // Don't overwrite a valid session with empty tabs (workspace switch triggers closeAllTabs
      // which would fire before the new workspace's restore; useTabBridge saves explicitly first)

      if (snapshot.tabs.length) lastNonEmptyRootRef.current = rootPath
      else if (lastNonEmptyRootRef.current !== rootPath) return
      window.api.saveTabSession(rootPath, { version: 6, ...snapshot })
    }

    function debouncedSave(): void {
      if (debounceTimer) clearTimeout(debounceTimer)
      debounceTimer = setTimeout(saveNow, DEBOUNCE_MS)
    }

    // Subscribe to tab changes (tabs array + activeTabId + tabGroups + split layout)
    const unsubTabs = useTabStore.subscribe(
      (s) => ({
        tabs: s.tabs,
        activeTabId: s.activeTabId,
        tabGroups: s.tabGroups,
        splitLayout: s.splitLayout,
        splitPanes: s.splitPanes,
        viewGroups: s.viewGroups,
        activeViewGroupId: s.activeViewGroupId,
        splitSizes: s.splitSizes,
        activePaneId: s.activePaneId
      }),
      (state) => {
        if (!isRestoringRef.current && state.tabs.some((tab) => !tab.isPopup))
          lastNonEmptyRootRef.current = useWorkspaceStore.getState().rootPath
        if (!isRestoringRef.current) debouncedSave()
      },
      {
        equalityFn: (a, b) =>
          a.tabs === b.tabs &&
          a.activeTabId === b.activeTabId &&
          a.tabGroups === b.tabGroups &&
          a.splitLayout === b.splitLayout &&
          a.splitPanes === b.splitPanes &&
          a.activePaneId === b.activePaneId &&
          a.viewGroups === b.viewGroups &&
          a.activeViewGroupId === b.activeViewGroupId &&
          a.splitSizes === b.splitSizes
      }
    )

    // Listen for ownership promotion. When this window gets promoted from
    // follower to owner (the previous owner closed), flush its current tabs
    // immediately so the on-disk session reflects what the user is seeing now.
    const unsubRoleChange = window.api.onTabSessionRoleChanged((payload) => {
      const rootPath = useWorkspaceStore.getState().rootPath
      setTabSessionRole(payload.workspacePath, payload.role)
      if (payload.role === 'owner' && payload.workspacePath === rootPath) {
        if (debounceTimer) clearTimeout(debounceTimer)
        saveNow()
      }
    })

    // Folds changed in another window on this workspace.
    const unsubEditorState = window.api.onEditorStateChanged(({ workspacePath, patch }) => {
      useHeadingCollapseStore.getState().applyRemotePatch(workspacePath, patch)
    })

    // Flush on window close
    const handleBeforeUnload = (): void => {
      if (debounceTimer) clearTimeout(debounceTimer)
      saveNow()
      flushHeadingCollapseState()
    }
    window.addEventListener('beforeunload', handleBeforeUnload)

    return () => {
      unsubTabs()
      unsubRoleChange()
      unsubEditorState()
      window.removeEventListener('beforeunload', handleBeforeUnload)
      if (debounceTimer) clearTimeout(debounceTimer)
    }
  }, [])

  // --- Restore logic ---
  useEffect(() => {
    let cancelled = false

    async function restoreSession(rootPath: string): Promise<void> {
      const restoreSeq = ++restoreSeqRef.current
      const isStaleRestore = (): boolean =>
        cancelled ||
        restoreSeq !== restoreSeqRef.current ||
        useWorkspaceStore.getState().rootPath !== rootPath

      if (!rootPath || cancelled) return

      // Query and cache the role for this workspace before any save can fire.
      // Restore runs regardless of role so followers also see prior tabs.
      const roleResult = await window.api.getTabSessionRole(rootPath)
      if (isStaleRestore()) return
      if (roleResult.success) {
        setTabSessionRole(rootPath, roleResult.role)
      }

      // Folds must be loaded before restored editors mount and read them.
      await loadHeadingCollapseState(rootPath).catch((err) => {
        console.error('[useTabPersistence] Failed to load editor state:', err)
      })
      if (isStaleRestore()) return

      const result = await window.api.loadTabSession(rootPath)
      if (!result.success || isStaleRestore()) return

      const { session } = result
      if (!session.tabs.length) return

      isRestoringRef.current = true

      try {
        // Legacy sessions (saved before `viewKind` was added to PersistedTab) need
        // the database registry to re-identify database tabs. Fetch it directly
        // from main so we don't race `useDatabaseRegistry`, which also reacts to
        // rootPath changes. Skip the fetch when every persisted tab already has
        // a viewKind — the common path after one save with the new code.
        const needsDatabaseFallback = session.tabs.some((t) => t.viewKind === undefined)
        let databasePaths = new Set<string>()
        if (needsDatabaseFallback) {
          const dbResult = await window.api.databaseGetAll(rootPath)
          if (isStaleRestore()) return
          if (dbResult.success) {
            databasePaths = databaseAbsolutePaths(rootPath, dbResult.databases)
          }
        }

        const results: Array<
          PromiseSettledResult<{ tab: PersistedTab; payload: TabOpenPayload | null }>
        > = []
        let restoredBytes = 0
        for (
          let offset = 0;
          offset < session.tabs.length;
          offset += MARKDOWN_LIMITS.concurrentReads
        ) {
          if (isStaleRestore()) return
          const batch = await Promise.allSettled(
            session.tabs
              .slice(offset, offset + MARKDOWN_LIMITS.concurrentReads)
              .map(async (tab) => ({
                tab,
                payload: await resolvePersistedTabPayload(tab, databasePaths)
              }))
          )
          for (const settled of batch) {
            if (settled.status === 'fulfilled' && settled.value.payload?.viewKind === 'editor') {
              const bytes = new TextEncoder().encode(
                settled.value.payload.diskFileContent
              ).byteLength
              if (restoredBytes + bytes > MARKDOWN_LIMITS.restoredBytes)
                settled.value.payload = createBlockedTabOpenPayload({
                  code: 'restore-budget',
                  limit: MARKDOWN_LIMITS.restoredBytes
                })
              else restoredBytes += bytes
            }
            results.push(settled)
          }
        }
        if (isStaleRestore()) return

        const documents: TabItem[] = []
        for (const settled of results) {
          if (isStaleRestore()) return
          if (settled.status === 'rejected') continue
          const { tab, payload } = settled.value
          if (!payload) continue

          documents.push({
            ...payload,
            id: tab.id,
            name: tab.name,
            parentName: tab.parentName,
            sessionId: createTabSessionId(),
            savedBodyContent: payload.bodyContent,
            previewNonce: 0,
            isEphemeral: tab.isEphemeral,
            diskNormalizedBody: ''
          })

          // Sessions saved before editor-state.json kept folds per tab:
          // migrate them once unless the note already has persisted folds.
          const headingState = useHeadingCollapseStore.getState()
          if (
            tab.collapsedHeadings &&
            tab.collapsedHeadings.length > 0 &&
            headingState.getCollapsed(tab.id).length === 0
          ) {
            headingState.setCollapsed(tab.id, tab.collapsedHeadings)
          }
        }

        if (isStaleRestore()) return
        if (documents.length) {
          lastNonEmptyRootRef.current = rootPath
          useTabStore.getState().restoreSession(session, documents)
        }
      } finally {
        if (restoreSeq === restoreSeqRef.current) {
          isRestoringRef.current = false
        }
      }
    }

    async function restoreAndReport(rootPath: string): Promise<void> {
      const expectedSeq = restoreSeqRef.current + 1
      try {
        await restoreSession(rootPath)
      } finally {
        if (
          !cancelled &&
          restoreSeqRef.current === expectedSeq &&
          useWorkspaceStore.getState().rootPath === rootPath
        ) {
          useWorkspaceOpenStore.getState().markRestored(rootPath)
        }
      }
    }

    // Subscribe before the initial restore so a workspace switch during its
    // asynchronous reads cannot be missed. Both paths report completion.
    const unsubscribe = useWorkspaceStore.subscribe(
      (s) => s.rootPath,
      (rootPath) => {
        void restoreAndReport(rootPath ?? '')
      }
    )
    const currentRootPath = useWorkspaceStore.getState().rootPath
    if (currentRootPath) void restoreAndReport(currentRootPath)

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])
}
