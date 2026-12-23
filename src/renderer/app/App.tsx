import { useEffect, type ReactElement } from 'react'
import { BRAND } from '@shared/brand'
import { MainLayout } from '../layouts/MainLayout'
import { Explorer, WorkspaceStartupGate, WorkspaceRuntime } from '../features/explorer'
import { Editor } from '../features/editor'
import {
  ToastProvider,
  ToastContainer,
  GlobalTooltip,
  ViewErrorBoundary,
  ViewErrorFallback
} from '../shared/components'
import { SettingsModal, useInitializeSettings } from '../features/settings'
import { OnboardingModal, useInitializeOnboarding } from '../features/onboarding'
import { UpdateBanner } from '../features/updater'
import { useRootName } from '../features/explorer/stores/workspaceStore'

function App(): ReactElement {
  // Load settings from electron-store on startup
  useInitializeSettings()
  useInitializeOnboarding()
  const rootName = useRootName()

  useEffect(() => {
    document.title = rootName ?? BRAND.name
  }, [rootName])

  return (
    <ToastProvider>
      <WorkspaceRuntime />
      <MainLayout
        explorer={
          <ViewErrorBoundary
            resetKey="explorer"
            viewLabel="explorer"
            fallback={({ retry }) => <ViewErrorFallback title="The sidebar" retry={retry} />}
          >
            <Explorer />
          </ViewErrorBoundary>
        }
        editor={<Editor />}
      />
      <WorkspaceStartupGate />
      <SettingsModal />
      <OnboardingModal />
      <UpdateBanner />
      <ToastContainer />
      <GlobalTooltip />
    </ToastProvider>
  )
}

export default App
