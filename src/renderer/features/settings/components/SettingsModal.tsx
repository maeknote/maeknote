import type { ReactElement } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { useRestoreFocus } from '@renderer/shared/hooks'
import { useSettingsStore, useSettingsOpen, useActivePage } from '../stores/settingsStore'
import { SettingsSidebar } from './SettingsSidebar'
import { GeneralPage } from './GeneralPage'
import { WorkspacePage } from './WorkspacePage'
import { SkillsPage } from './SkillsPage'
import { AboutPage } from './AboutPage'

const PAGE_TITLES: Record<string, string> = {
  general: 'General',
  workspace: 'Workspace',
  skills: 'Skills',
  about: 'About'
}

/**
 * Shared FloatingMenu dropdowns portal to <body>, outside the dialog content.
 * Interactions with them must not dismiss the dialog; the menu closes itself.
 */
function isInsideFloatingMenu(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('.menu-container[role="menu"]') !== null
}

function isFloatingMenuOpen(): boolean {
  return document.querySelector('.menu-container[role="menu"]') !== null
}

export function SettingsModal(): ReactElement {
  const isOpen = useSettingsOpen()
  const activePage = useActivePage()
  const closeSettings = useSettingsStore((s) => s.closeSettings)
  const title = PAGE_TITLES[activePage]
  const restoreFocus = useRestoreFocus(isOpen)

  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) closeSettings()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/20 backdrop-blur-sm" />
        <Dialog.Content
          className="glass-modal fixed left-1/2 top-1/2 z-50 flex h-[min(560px,80vh)] w-[min(760px,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-hidden text-neutral-ink outline-none"
          onCloseAutoFocus={restoreFocus}
          onEscapeKeyDown={(event) => {
            // Let an open dropdown handle Escape first.
            if (isFloatingMenuOpen()) event.preventDefault()
          }}
          onInteractOutside={(event) => {
            if (isInsideFloatingMenu(event.target)) event.preventDefault()
          }}
        >
          <Dialog.Description className="sr-only">
            Change appearance, editor, workspace, skills and app settings.
          </Dialog.Description>

          {/* Left sidebar menu */}
          <SettingsSidebar />

          {/* Right content panel */}
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            {/* Header with close button */}
            <div className="flex items-center justify-between gap-3 border-b border-[var(--glass-border)] px-6 py-4">
              <Dialog.Title className="truncate text-sm font-medium text-neutral-ink">
                {title}
              </Dialog.Title>
              <Dialog.Close
                className="focus-ring-red flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-text transition-colors hover:bg-surface-overlay hover:text-neutral-ink"
                aria-label="Close settings"
              >
                <X className="h-3.5 w-3.5" />
              </Dialog.Close>
            </div>

            {/* Page content */}
            <div className="flex-1 overflow-y-auto px-6 py-4">
              {activePage === 'general' && <GeneralPage />}
              {activePage === 'workspace' && <WorkspacePage />}
              {activePage === 'skills' && <SkillsPage />}
              {activePage === 'about' && <AboutPage />}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
