// NotePopupModal — renders a row's markdown file inside a modal-styled container
// with the EXACT same editor infrastructure as a normal tab (TitleBar, Breadcrumb,
// FrontmatterPanel, EditorPane). A temporary TabItem is added to useTabStore so all
// store-backed components work natively.

import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { Loader2, X } from 'lucide-react'
import { useTabStore } from '../../editor/stores/tabStore'
import {
  useAutoSaveStore,
  SAVED_DISPLAY_DURATION,
  AUTOSAVE_DEBOUNCE_DELAY
} from '../../editor/hooks/useAutoSave'
import { TitleBar } from '../../editor/components/TitleBar'
import { Breadcrumb } from '../../editor/components/Breadcrumb'
import { FrontmatterPanel } from '../../editor/components/FrontmatterPanel'
import { EditorPane } from '../../editor/components/EditorPane'
import {
  splitFrontmatter,
  composeMarkdownFile,
  getTabFileContent,
  hasSemanticChangeFromDisk,
  isTabDirty
} from '../../editor/utils/frontmatter'
import type { TabItem, TabOpenPayload } from '../../editor/types'
import { useToast } from '@renderer/shared/components'

interface NotePopupModalProps {
  filePath: string
  onClose: () => void
  onSaved?: () => void
  /** Optional rename hook. Called when the user edits the title and submits.
   *  The parent must do the actual rename (databaseRenameRow IPC) and update
   *  its own popupFilePath state to the new absolute path so this modal
   *  picks up the new file via its filePath prop. Throws on failure. */
  onRename?: (newFileName: string) => Promise<void>
}

export function NotePopupModal({
  filePath,
  onClose,
  onSaved,
  onRename
}: NotePopupModalProps): ReactElement | null {
  const [ready, setReady] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const { showToast } = useToast()

  // Subscribe to the popup's tab in the store for live updates.
  const popupTab = useTabStore((s) => s.tabs.find((t) => t.id === filePath) ?? null)

  // Load file, parse frontmatter, inject a temporary tab into the store.
  useEffect(() => {
    let cancelled = false

    void window.api.readFile(filePath).then((result) => {
      if (cancelled) return

      if (!result.success) {
        setLoadError(result.error)
        return
      }
      if (result.kind !== 'markdown' && result.kind !== 'text') {
        setLoadError('This file cannot be opened as a note.')
        return
      }

      const payload: TabOpenPayload = splitFrontmatter(result.content)
      const fileName = filePath.split('/').pop() ?? 'Untitled'
      const parentSegments = filePath.split('/')
      const parentName = parentSegments.length >= 2 ? parentSegments[parentSegments.length - 2] : ''

      const newTab: TabItem = {
        id: filePath,
        name: fileName,
        parentName,
        bodyContent: payload.bodyContent,
        savedBodyContent: payload.bodyContent,
        frontmatter: payload.frontmatter,
        viewKind: 'editor',
        previewFormat: null,
        previewNonce: 0,
        isEphemeral: false,
        isPopup: true,
        diskFileContent: payload.diskFileContent,
        diskNormalizedBody: ''
      }

      // Add to store WITHOUT activating (keep database tab active).
      useTabStore.setState((state) => {
        // If a tab with this id already exists, don't duplicate.
        if (state.tabs.some((t) => t.id === filePath)) return state
        return { tabs: [...state.tabs, newTab] }
      })

      setReady(true)
    })

    return () => {
      cancelled = true
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current)
      // Fire-and-forget save of any unsaved edits before discarding the temp tab.
      const tab = useTabStore.getState().tabs.find((t) => t.id === filePath)
      if (tab && tab.viewKind === 'editor' && isTabDirty(tab)) {
        if (!hasSemanticChangeFromDisk(tab)) {
          useTabStore.getState().markSaved(filePath)
        } else {
          const content = getTabFileContent(tab)
          void window.api.writeFile(filePath, content).then((result) => {
            if (result.success) {
              useTabStore.getState().markSaved(filePath)
              useTabStore.getState().setDiskFileContent(filePath, content)
            }
          })
        }
      }
      useTabStore.setState((state) => ({
        tabs: state.tabs.filter((t) => t.id !== filePath)
      }))
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
    }
  }, [filePath])

  // Close on Escape — bubbling phase so child popovers can stop propagation.
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    el.addEventListener('keydown', handleKeyDown)
    return () => el.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  // --- Editor wiring (mirrors Editor.tsx) ---

  const handleUpdate = useCallback(
    (content: string) => {
      useTabStore.getState().updateBodyContent(filePath, content)
    },
    [filePath]
  )

  const handleSave = useCallback(
    async (content: string) => {
      const currentTab = useTabStore.getState().tabs.find((t) => t.id === filePath)
      if (!currentTab || currentTab.viewKind !== 'editor') return

      if (currentTab.bodyContent !== content) {
        useTabStore.getState().updateBodyContent(filePath, content)
      }

      const tabForSave =
        useTabStore.getState().tabs.find((t) => t.id === filePath) ?? currentTab

      // Normalization-only diff → don't rewrite the disk file.
      if (!hasSemanticChangeFromDisk(tabForSave)) {
        useTabStore.getState().markSaved(filePath)
        return
      }

      const nextContent = composeMarkdownFile(
        tabForSave.frontmatter.raw,
        content,
        tabForSave.frontmatter.lineEnding
      )

      const { setStatus } = useAutoSaveStore.getState()
      setStatus('saving')
      const result = await window.api.writeFile(filePath, nextContent)
      if (result.success) {
        useTabStore.getState().markSaved(filePath)
        useTabStore.getState().setDiskFileContent(filePath, nextContent)
        setStatus('saved')
        if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
        savedTimerRef.current = setTimeout(() => setStatus('idle'), SAVED_DISPLAY_DURATION)
        onSaved?.()
      } else {
        setStatus('idle')
        showToast(`Failed to save: ${result.error}`, 'error')
      }
    },
    [filePath, onSaved, showToast]
  )

  const handleRename = useCallback(
    async (newFileName: string) => {
      if (!onRename) return
      // Flush any pending body/frontmatter edits to the OLD path BEFORE the
      // rename so the unmount-cleanup save (which still references the old
      // path via the closure) sees a clean tab and doesn't try to write to a
      // file that no longer exists. After this awaits, isTabDirty(tab) is
      // false because handleSave called markSaved.
      const tab = useTabStore.getState().tabs.find((t) => t.id === filePath)
      if (tab && tab.viewKind === 'editor' && isTabDirty(tab)) {
        await handleSave(tab.bodyContent)
      }
      // Parent performs the IPC rename and is expected to update its
      // popupFilePath state to the new absolute path. That re-renders this
      // modal with a new `filePath` prop, which makes the load effect tear
      // down the old tab and load the renamed file fresh.
      await onRename(newFileName)
    },
    [filePath, handleSave, onRename]
  )

  // Debounced auto-save: useAutoSave only tracks the active tab, but the popup
  // tab is intentionally non-active, so it needs its own debounce loop.
  useEffect(() => {
    if (!ready) return
    const unsubscribe = useTabStore.subscribe(
      (state) => {
        const tab = state.tabs.find((t) => t.id === filePath)
        if (!tab || tab.viewKind !== 'editor') return null
        return getTabFileContent(tab)
      },
      () => {
        if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current)
        autosaveTimerRef.current = setTimeout(() => {
          const tab = useTabStore.getState().tabs.find((t) => t.id === filePath)
          if (!tab || tab.viewKind !== 'editor' || !isTabDirty(tab)) return
          void handleSave(tab.bodyContent)
        }, AUTOSAVE_DEBOUNCE_DELAY)
      }
    )
    return unsubscribe
  }, [filePath, ready, handleSave])

  // Portal target: the editor content area below the tab bar.
  const portalTarget = document.getElementById('editor-content-area')
  if (!portalTarget) return null

  return createPortal(
    <div ref={containerRef} className="absolute inset-0 z-50">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/15" onClick={onClose} />

      {/* Page panel — inset from edges so it reads as a modal */}
      <div className="absolute inset-3 flex flex-col overflow-hidden glass-modal">
        {/* Close button */}
        <button
          onClick={onClose}
          className="absolute top-3 right-3 z-10 w-7 h-7 flex items-center justify-center rounded-full text-muted-text hover:text-neutral-ink hover:bg-surface-overlay transition-colors"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>

        {loadError && (
          <div className="h-full flex items-center justify-center text-sm text-red-500">
            {loadError}
          </div>
        )}

        {!ready && !loadError && (
          <div className="h-full flex items-center justify-center text-muted-text">
            <Loader2 className="w-4 h-4 animate-spin" />
          </div>
        )}

        {ready && popupTab && (
          <>
            <TitleBar tab={popupTab} onRename={handleRename} />
            <Breadcrumb tab={popupTab} />
            <div className="flex-1 overflow-hidden">
              <div className="flex h-full flex-col overflow-hidden">
                {popupTab.frontmatter.hasFrontmatter && (
                  <FrontmatterPanel
                    tab={popupTab}
                    onSave={() => void handleSave(popupTab.bodyContent)}
                  />
                )}
                <div className="flex-1 overflow-hidden">
                  <EditorPane
                    key={popupTab.id}
                    tabId={popupTab.id}
                    initialContent={popupTab.bodyContent}
                    onUpdate={handleUpdate}
                    onSave={handleSave}
                  />
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>,
    portalTarget
  )
}
