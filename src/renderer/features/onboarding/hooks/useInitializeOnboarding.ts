import { useEffect } from 'react'
import { useOnboardingStore } from '../stores/onboardingStore'

// Toggle this to true during development to always show the onboarding modal on every app start.
// Set to false for production so it only shows on first install.
const DEV_ALWAYS_SHOW_ONBOARDING = false

export function useInitializeOnboarding(): void {
  const openOnboarding = useOnboardingStore((s) => s.openOnboarding)

  useEffect(() => {
    async function check(): Promise<void> {
      if (DEV_ALWAYS_SHOW_ONBOARDING) {
        openOnboarding()
        return
      }

      const result = await window.api.getOnboardingSeen()
      if (result.success && !result.seen) {
        openOnboarding()
      }
    }
    check()
  }, [openOnboarding])
}
