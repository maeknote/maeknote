import { create } from 'zustand'

// Keep in sync with the slides in OnboardingModal.
const TOTAL_STEPS = 2

interface OnboardingState {
  isOpen: boolean
  currentStep: number
  totalSteps: number
  openOnboarding: () => void
  closeOnboarding: () => void
  nextStep: () => void
  prevStep: () => void
  goToStep: (step: number) => void
}

export const useOnboardingStore = create<OnboardingState>()((set) => ({
  isOpen: false,
  currentStep: 0,
  totalSteps: TOTAL_STEPS,
  openOnboarding: () => set({ isOpen: true, currentStep: 0 }),
  closeOnboarding: () => set({ isOpen: false, currentStep: 0 }),
  nextStep: () =>
    set((state) => ({
      currentStep: Math.min(state.currentStep + 1, TOTAL_STEPS - 1)
    })),
  prevStep: () =>
    set((state) => ({
      currentStep: Math.max(state.currentStep - 1, 0)
    })),
  goToStep: (step: number) => set({ currentStep: Math.max(0, Math.min(step, TOTAL_STEPS - 1)) })
}))

export const useOnboardingOpen = (): boolean => useOnboardingStore((s) => s.isOpen)
export const useOnboardingStep = (): number => useOnboardingStore((s) => s.currentStep)
