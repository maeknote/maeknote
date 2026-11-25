// NotePopupModal — renders a row's markdown file inside a modal-styled container
// with the EXACT same editor infrastructure as a normal tab (TitleBar with breadcrumb,
// FrontmatterPanel, EditorPane). A temporary TabItem is added to useTabStore so all
// store-backed components work natively.

import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import { Loader2, X } from 'lucide-react'
import { createTabSessionId, useTabStore } from '../../editor/stores/tabStore'
import { AUTOSAVE_DEBOUNCE_DELAY } from '../../editor/hooks/useAutoSave'
import {
  describeUnsavedOutcome,
  findTabBySession,
  isSaveSettled,
  runAfterSave,
  saveTabSession
} from '../../editor/services/tabSaveService'
import { discardEditBuffers } from '../../editor/services/editBuffers'
import { SaveProblemBanner } from '../../editor/components/SaveProblemBanner'
import { TitleBar } from '../../editor/components/TitleBar'
import { FrontmatterPanel } from '../../editor/components/FrontmatterPanel'
import { EditorPane } from '../../editor/components/EditorPane'
import { scrollIntoViewNextFrame } from '../../editor/components/backlinks/BacklinksSection'
import { toTabOpenPayload } from '../../editor/utils/readFileView'
import { describeMarkdownAdmissionFailure } from '@shared/documentAdmission'
import { UnsupportedFileView } from '../../editor/components/UnsupportedFileView'
import { splitFrontmatter, getTabFileContent, isTabDirty } from '../../editor/utils/frontmatter'
import type { TabItem, TabOpenPayload } from '../../editor/types'
import { useToast, ViewErrorBoundary, ViewErrorFallback } from '@renderer/shared/components'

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
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Session of the hidden tab this popup created (null when it reuses a normal tab). */
  const ownedSessionRef = useRef<string | null>(null)
  const previousPathRef = useRef<string | null>(null)
  /** Old path of a rename started here; the next filePath is its destination. */
  const renameFromRef = useRef<string | null>(null)
  const closingRef = useRef(false)
  const propertiesRef = useRef<HTMLElement>(null)
  const revealProperties = useCallback(() => scrollIntoViewNextFrame(propertiesRef), [])
  const { showToast } = useToast()

  const popupTab = useTabStore((s) =>
    sessionId ? (s.tabs.find((t) => t.sessionId === sessionId) ?? null) : null
  )

  useEffect(() => {
    if (sessionId && !popupTab) onClose()
  }, [sessionId, popupTab, onClose])

  useEffect(() => {
    if (!sessionId) return
    useTabStore.getState().retainPopupSession(sessionId)
    return () => useTabStore.getState().releasePopupSession(sessionId)
  }, [sessionId])

  /**
   * Let go of a popup-owned tab after saving it. If the save fails the draft
   * is not thrown away: the tab becomes a normal tab with its banner.
   */
  const releaseOwnedSession = useCallback(
    async (owned: string): Promise<void> => {
      const outcome = await saveTabSession(owned)
      const tab = findTabBySession(owned)
      if (!tab) return
      if (isSaveSettled(outcome)) {
        useTabStore.getState().applyDocumentUpdate((state) => ({
          tabs: state.tabs.filter((t) => t.sessionId !== owned)
        }))
        return
      }
      useTabStore.getState().applyDocumentUpdate((state) => ({
        tabs: state.tabs.map((t) => (t.sessionId === owned ? { ...t, isPopup: false } : t))
      }))
      useTabStore.getState().setActiveTab(tab.id)
      showToast(`${describeUnsavedOutcome(outcome)} It was opened as a tab.`, 'error')
    },
    [showToast]
  )
  const releaseRef = useRef(releaseOwnedSession)
  useEffect(() => {
    releaseRef.current = releaseOwnedSession
  }, [releaseOwnedSession])

  // Resolve the editing session for `filePath`: follow a rename, reuse a tab
  // that is already open, or load the file into a hidden popup-owned tab.
  useEffect(() => {
    let cancelled = false
    const previousPath = previousPathRef.current
    previousPathRef.current = filePath

    if (previousPath && renameFromRef.current === previousPath && previousPath !== filePath) {
      renameFromRef.current = null
      const store = useTabStore.getState()
      if (!store.tabs.some((t) => t.id === filePath)) store.rebasePaths(previousPath, filePath)
    }

    const existing = useTabStore.getState().tabs.find((t) => t.id === filePath)
    const owned = ownedSessionRef.current
    if (owned && existing?.sessionId !== owned) {
      // The popup moved on to another note: save and drop the previous one.
      ownedSessionRef.current = null
      void releaseRef.current(owned)
    }

    if (existing) {
      setSessionId(existing.sessionId)
      setLoadError(null)
      return
    }

    setSessionId(null)
    void window.api.readFile(filePath).then((result) => {
      if (cancelled) return

      if (!result.success) {
        setLoadError(result.error)
        return
      }
      if (result.kind !== 'markdown' && result.kind !== 'text' && result.kind !== 'blocked') {
        setLoadError('This file cannot be opened as a note.')
        return
      }

      // A tab may have been opened for this file while it was loading.
      const raced = useTabStore.getState().tabs.find((t) => t.id === filePath)
      if (raced) {
        setSessionId(raced.sessionId)
        return
      }

      const payload: TabOpenPayload =
        result.kind === 'text'
          ? splitFrontmatter(result.content, result.baseline)
          : toTabOpenPayload(result)
      const fileName = filePath.split('/').pop() ?? 'Untitled'
      const parentSegments = filePath.split('/')
      const parentName = parentSegments.length >= 2 ? parentSegments[parentSegments.length - 2] : ''
      const newSessionId = createTabSessionId()

      const newTab: TabItem = {
        ...payload,
        id: filePath,
        sessionId: newSessionId,
        name: fileName,
        parentName,
        savedBodyContent: payload.bodyContent,
        previewNonce: 0,
        isEphemeral: false,
        isPopup: true,
        diskNormalizedBody: ''
      }

      // Add to store WITHOUT activating (keep database tab active).
      useTabStore.getState().applyDocumentUpdate((state) => ({ tabs: [...state.tabs, newTab] }))
      ownedSessionRef.current = newSessionId
      setLoadError(null)
      setSessionId(newSessionId)
    })

    return () => {
      cancelled = true
    }
  }, [filePath])

  // Unmounted without going through requestClose (parent re-render, view
  // switch): still save, and keep the draft as a tab if that fails.
  useEffect(() => {
    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current)
      const owned = ownedSessionRef.current
      ownedSessionRef.current = null
      if (owned) void releaseRef.current(owned)
    }
  }, [])

  const dropOwnedTab = useCallback(() => {
    const owned = ownedSessionRef.current
    ownedSessionRef.current = null
    if (!owned) return
    useTabStore.getState().applyDocumentUpdate((state) => ({
      tabs: state.tabs.filter((t) => t.sessionId !== owned)
    }))
  }, [])

  /** Close / Escape / backdrop: wait for the save; on failure stay open. */
  const requestClose = useCallback(async () => {
    if (closingRef.current) return
    closingRef.current = true
    try {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current)
      if (sessionId) {
        const outcome = await saveTabSession(sessionId, { showStatus: true })
        if (!isSaveSettled(outcome)) {
          showToast(describeUnsavedOutcome(outcome), 'error')
          return
        }
        if (outcome === 'saved') onSaved?.()
      }
      dropOwnedTab()
      onClose()
    } finally {
      closingRef.current = false
    }
  }, [sessionId, onClose, onSaved, showToast, dropOwnedTab])

  /** Banner "Close": the user chose to drop the draft of a popup-owned note. */
  const discardAndClose = useCallback(() => {
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current)
    if (ownedSessionRef.current) discardEditBuffers(ownedSessionRef.current)
    dropOwnedTab()
    onClose()
  }, [dropOwnedTab, onClose])

  // Close on Escape — bubbling phase so child popovers can stop propagation.
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') void requestClose()
    }
    el.addEventListener('keydown', handleKeyDown)
    return () => el.removeEventListener('keydown', handleKeyDown)
  }, [requestClose])

  // --- Editor wiring (mirrors Editor.tsx) ---

  const handleUpdate = useCallback(
    (content: string) => {
      const tab = sessionId ? findTabBySession(sessionId) : undefined
      if (tab) useTabStore.getState().updateBodyContent(tab.id, content)
    },
    [sessionId]
  )

  const handleSave = useCallback(
    async (content?: string) => {
      if (!sessionId) return
      const tab = findTabBySession(sessionId)
      if (!tab || tab.viewKind !== 'editor') return
      if (content !== undefined && tab.bodyContent !== content) {
        useTabStore.getState().updateBodyContent(tab.id, content)
      }
      const outcome = await saveTabSession(sessionId, { showStatus: true })
      if (outcome === 'saved') onSaved?.()
    },
    [sessionId, onSaved]
  )

  const handleRename = useCallback(
    async (newFileName: string) => {
      if (!onRename || !sessionId) return
      const tab = findTabBySession(sessionId)
      if (!tab) return
      // Save, then rename while saves of this note wait; the parent switches
      // `filePath` to the new name and the session effect follows it.
      renameFromRef.current = tab.id
      const result = await runAfterSave(sessionId, () => onRename(newFileName))
      if (!result.ok) {
        renameFromRef.current = null
        const message = describeUnsavedOutcome(result.outcome)
        showToast(message, 'error')
        throw new Error(message)
      }
    },
    [sessionId, onRename, showToast]
  )

  // Debounced auto-save: useAutoSave only tracks the active tab, but the popup
  // tab is intentionally non-active, so it needs its own debounce loop.
  useEffect(() => {
    if (!sessionId) return
    const unsubscribe = useTabStore.subscribe(
      (state) => {
        const tab = state.tabs.find((t) => t.sessionId === sessionId)
        if (!tab || tab.viewKind !== 'editor') return null
        return getTabFileContent(tab)
      },
      () => {
        if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current)
        autosaveTimerRef.current = setTimeout(() => {
          const tab = findTabBySession(sessionId)
          if (!tab || !isTabDirty(tab) || tab.saveState?.status === 'conflict') return
          void handleSave()
        }, AUTOSAVE_DEBOUNCE_DELAY)
      }
    )
    return unsubscribe
  }, [sessionId, handleSave])

  // Flat, icon-only; sits last in the file header so it never covers its buttons.
  const closeButton = (
    <button
      type="button"
      onClick={() => void requestClose()}
      className="preview-frame-icon-button"
      aria-label="Close"
      data-tooltip="Close"
    >
      <X size={16} />
    </button>
  )

  // Portal target: the editor content area below the tab bar.
  const portalTarget = document.getElementById('editor-content-area')
  if (!portalTarget) return null

  return createPortal(
    <div ref={containerRef} className="absolute inset-0 z-50">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/20 backdrop-blur-sm"
        onClick={() => void requestClose()}
      />

      {/* Page panel — inset from edges so it reads as a modal */}
      <div className="absolute inset-3 flex flex-col overflow-hidden glass-modal">
        {/* Before the note loads there is no header to hold the close button. */}
        {!popupTab && <div className="absolute top-0.5 right-3 z-10">{closeButton}</div>}

        {loadError && (
          <div className="h-full flex items-center justify-center text-sm text-[var(--color-destructive)]">
            {loadError}
          </div>
        )}

        {!popupTab && !loadError && (
          <div className="h-full flex items-center justify-center text-muted-text">
            <Loader2 className="w-4 h-4 animate-spin" />
          </div>
        )}

        {popupTab && (
          <>
            <TitleBar
              tab={popupTab}
              onRename={handleRename}
              actions={closeButton}
              onPropertiesOpened={revealProperties}
            />
            <SaveProblemBanner tab={popupTab} onDiscardClose={discardAndClose} />
            <div className="flex-1 overflow-hidden">
              {popupTab.viewKind === 'blocked' ? (
                <UnsupportedFileView
                  message={describeMarkdownAdmissionFailure(popupTab.blockedReason)}
                  filePath={popupTab.id}
                />
              ) : (
                <ViewErrorBoundary
                  resetKey={`popup-editor:${popupTab.sessionId}`}
                  viewLabel="popup-markdown-editor"
                  fallback={({ retry }) => <ViewErrorFallback title="This note" retry={retry} />}
                >
                  <EditorPane
                    key={popupTab.id}
                    tabId={popupTab.id}
                    initialContent={popupTab.bodyContent}
                    onUpdate={handleUpdate}
                    onSave={(content) => void handleSave(content)}
                    header={
                      popupTab.frontmatter.hasFrontmatter && (
                        <FrontmatterPanel
                          ref={propertiesRef}
                          tab={popupTab}
                          onSave={() => void handleSave(popupTab.bodyContent)}
                        />
                      )
                    }
                  />
                </ViewErrorBoundary>
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    portalTarget
  )
}
