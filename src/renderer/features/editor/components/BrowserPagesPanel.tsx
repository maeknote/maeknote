import { useEffect, useState, type ReactElement } from 'react'
import type { CustomPagePermissionRequest } from '@shared/types'
import { Button, useToast } from '@renderer/shared/components'
import { useWorkspaceStore } from '@renderer/features/explorer'
import { useBrowserPageStore } from '../stores/browserPageStore'

/** External pages live until Stop, workspace switch, window close or app exit. */
export function BrowserPagesPanel(): ReactElement | null {
  const pages = useBrowserPageStore((state) => state.pages)
  const root = useWorkspaceStore((state) => state.rootPath)
  const [requests, setRequests] = useState<CustomPagePermissionRequest[]>([])
  const [busy, setBusy] = useState(false)
  const { showToast } = useToast()
  useEffect(() => {
    useBrowserPageStore.setState({ pages: [] })
    setRequests([])
  }, [root])
  useEffect(
    () =>
      window.api.onCustomPagePermission((event) => {
        if (!useBrowserPageStore.getState().pages.some((page) => page.mountId === event.mountId))
          return
        setRequests((current) =>
          event.status === 'pending'
            ? [...current.filter((request) => request.requestId !== event.requestId), event]
            : current.filter((request) => request.requestId !== event.requestId)
        )
      }),
    []
  )
  useEffect(() => {
    let cancelled = false
    for (const page of pages)
      void window.api.customPageState(page.mountId).then((result) => {
        if (cancelled || !result.success) return
        if (page.granted !== result.state.granted)
          useBrowserPageStore.setState((state) => ({
            pages: state.pages.map((item) =>
              item.mountId === page.mountId ? { ...item, granted: result.state.granted } : item
            )
          }))
        const pending = result.state.pending
        if (pending)
          setRequests((current) => [
            ...current.filter((request) => request.requestId !== pending.requestId),
            pending
          ])
      })
    return () => {
      cancelled = true
    }
  }, [pages])
  useEffect(
    () =>
      window.api.onCustomPageGrant((event) => {
        useBrowserPageStore.setState((state) => ({
          pages: state.pages.map((page) =>
            page.page === event.page && page.granted !== event.granted
              ? { ...page, granted: event.granted }
              : page
          )
        }))
      }),
    []
  )
  if (!pages.length) return null
  return (
    <section
      className="shrink-0 border-b border-border-gray bg-warm-vellum px-3 py-1 text-xs"
      aria-label="External browser pages"
    >
      {pages.map((page) => (
        <div key={page.mountId} className="flex items-center justify-between gap-2">
          <span className="truncate">Browser page: {page.page}</span>
          {page.mode === 'free' && page.writable && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                void window.api
                  .customPageSetGrant(page.mountId, !page.granted)
                  .then((result) => {
                    if (!result.success) showToast(result.error, 'error')
                  })
                  .catch(() => showToast('Failed to change saving permission', 'error'))
              }}
            >
              {page.granted ? 'Lock saving' : 'Allow saving'}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              void window.api
                .stopBrowserPage(page.mountId)
                .then(() => {
                  useBrowserPageStore.setState((state) => ({
                    pages: state.pages.filter((item) => item.mountId !== page.mountId)
                  }))
                  setRequests((current) =>
                    current.filter((request) => request.mountId !== page.mountId)
                  )
                })
                .catch(() => showToast('Failed to stop browser page', 'error'))
            }}
          >
            Stop
          </Button>
        </div>
      ))}
      {requests.map((request) => (
        <div
          key={request.requestId}
          role="alert"
          className="flex flex-wrap items-center gap-2 py-2"
        >
          <span>
            Browser page {request.page} wants to save: {request.files.join(', ')}. Allow saving in{' '}
            {request.scope || 'this workspace'}?
          </span>
          {[false, true].map((allow) => (
            <Button
              size="sm"
              variant={allow ? 'default' : 'outline'}
              disabled={busy}
              key={String(allow)}
              onClick={() => {
                setBusy(true)
                void window.api
                  .customPageDecide(request.requestId, allow)
                  .then((result) => {
                    if (!result.success) showToast(result.error, 'error')
                  })
                  .finally(() => setBusy(false))
              }}
            >
              {allow ? 'Allow' : 'Deny'}
            </Button>
          ))}
        </div>
      ))}
    </section>
  )
}
