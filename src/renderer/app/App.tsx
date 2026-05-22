import { useEffect, type ReactElement } from 'react'
import { MainLayout } from '../layouts/MainLayout'
import { Explorer, WorkspaceStartupGate } from '../features/explorer'
import { Editor } from '../features/editor'
import { RightPanel } from '../features/chat'
import { ToastProvider, ToastContainer } from '../shared/components'
import { SettingsModal, useInitializeSettings } from '../features/settings'
import { OnboardingModal, useInitializeOnboarding } from '../features/onboarding'
import { UpdateBanner } from '../features/updater'
import { useRootName } from '../features/explorer/stores/workspaceStore'
import { MeetingRecordingApp } from '../features/meeting-notes'

function WorkspaceApp(): ReactElement {
  // Load settings from electron-store on startup
  useInitializeSettings()
  useInitializeOnboarding()
  const rootName = useRootName()

  useEffect(() => {
    document.title = rootName ?? 'MaekNote'
  }, [rootName])

  return (
    <ToastProvider>
      <MainLayout explorer={<Explorer />} editor={<Editor />} chatPanel={<RightPanel />} />
      <WorkspaceStartupGate />
      <SettingsModal />
      <OnboardingModal />
      <UpdateBanner />
      <ToastContainer />
    </ToastProvider>
  )
}

function App(): ReactElement {
  if (new URLSearchParams(window.location.search).get('meetingRecording') === '1') {
    return <MeetingRecordingApp />
  }

  return <WorkspaceApp />
}

export default App
