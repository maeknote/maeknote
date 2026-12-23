import type { ReactElement } from 'react'
import { useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, ArrowLeft } from 'lucide-react'
import { Button } from '@renderer/shared/components'
import { BRAND } from '@shared/brand'
import { useOnboardingStore, useOnboardingOpen, useOnboardingStep } from '../stores/onboardingStore'

// ---------------------------------------------------------------------------
// Mockup illustrations (inline SVG)
// ---------------------------------------------------------------------------

function AppLogoMark(): ReactElement {
  return (
    <svg width="64" height="64" viewBox="0 0 64 64" fill="none">
      <rect width="64" height="64" rx="14" fill="#FAF9F6" />
      <rect x="18" y="14" width="10" height="36" rx="2" fill="#C04E3E" />
      <rect x="28" y="14" width="5" height="36" rx="1" fill="#C04E3E" opacity="0.5" />
      <rect x="33" y="14" width="5" height="36" rx="1" fill="#C04E3E" opacity="0.25" />
    </svg>
  )
}

function MockupWorkspace(): ReactElement {
  return (
    <svg
      width="100%"
      height="140"
      viewBox="0 0 400 140"
      fill="none"
      className="rounded-lg overflow-hidden"
    >
      {/* Background */}
      <rect width="400" height="140" rx="8" fill="#F9F9F8" />
      {/* Explorer sidebar */}
      <rect x="0" y="0" width="100" height="140" rx="8" fill="#F8F7F2" />
      <rect x="12" y="12" width="50" height="6" rx="2" fill="#C04E3E" opacity="0.3" />
      {/* Tree items */}
      <rect x="12" y="26" width="10" height="10" rx="2" fill="#C04E3E" opacity="0.2" />
      <rect x="26" y="28" width="56" height="6" rx="2" fill="#9ca3af" opacity="0.4" />
      <rect x="22" y="42" width="8" height="8" rx="1" fill="#6B7280" opacity="0.2" />
      <rect x="34" y="43" width="48" height="5" rx="2" fill="#9ca3af" opacity="0.3" />
      <rect x="22" y="55" width="8" height="8" rx="1" fill="#6B7280" opacity="0.2" />
      <rect x="34" y="56" width="40" height="5" rx="2" fill="#9ca3af" opacity="0.3" />
      <rect x="22" y="68" width="8" height="8" rx="1" fill="#6B7280" opacity="0.2" />
      <rect x="34" y="69" width="52" height="5" rx="2" fill="#9ca3af" opacity="0.3" />
      <rect x="12" y="84" width="10" height="10" rx="2" fill="#C04E3E" opacity="0.2" />
      <rect x="26" y="86" width="44" height="6" rx="2" fill="#9ca3af" opacity="0.4" />
      {/* Editor area */}
      <rect x="108" y="0" width="292" height="140" fill="#FFFFFF" />
      {/* Tab bar */}
      <rect x="108" y="0" width="292" height="20" fill="#F8F7F2" />
      <rect x="114" y="5" width="44" height="10" rx="3" fill="#FFFFFF" />
      <rect x="118" y="8" width="36" height="4" rx="1" fill="#171717" opacity="0.3" />
      <rect x="162" y="8" width="28" height="4" rx="1" fill="#9ca3af" opacity="0.3" />
      {/* Title */}
      <rect x="120" y="30" width="120" height="8" rx="2" fill="#171717" opacity="0.2" />
      {/* Text lines */}
      <rect x="120" y="50" width="170" height="4" rx="1" fill="#6B7280" opacity="0.15" />
      <rect x="120" y="60" width="150" height="4" rx="1" fill="#6B7280" opacity="0.15" />
      <rect x="120" y="70" width="160" height="4" rx="1" fill="#6B7280" opacity="0.15" />
      <rect x="120" y="80" width="100" height="4" rx="1" fill="#6B7280" opacity="0.15" />
      <rect x="120" y="96" width="140" height="4" rx="1" fill="#6B7280" opacity="0.15" />
      <rect x="120" y="106" width="165" height="4" rx="1" fill="#6B7280" opacity="0.15" />
      {/* Outer rounded border */}
      <rect
        x="0.5"
        y="0.5"
        width="399"
        height="139"
        rx="7.5"
        stroke="#E5E5E5"
        strokeWidth="1"
        fill="none"
      />
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Step definitions
// ---------------------------------------------------------------------------

interface StepContent {
  mockup: ReactElement
  title: string
  subtitle: string
}

const STEPS: StepContent[] = [
  {
    mockup: (
      <div className="flex flex-col items-center py-6">
        <AppLogoMark />
      </div>
    ),
    title: `Welcome to ${BRAND.name}`,
    subtitle: 'A local-first productivity tool for your notes, files, and ideas.'
  },
  {
    mockup: <MockupWorkspace />,
    title: 'Workspace & Files',
    subtitle:
      'Organize notes in local workspaces with a markdown editor, file explorer, and database tables.'
  }
]

// ---------------------------------------------------------------------------
// Modal component
// ---------------------------------------------------------------------------

export function OnboardingModal(): ReactElement | null {
  const isOpen = useOnboardingOpen()
  const currentStep = useOnboardingStep()
  const totalSteps = useOnboardingStore((s) => s.totalSteps)
  const closeOnboarding = useOnboardingStore((s) => s.closeOnboarding)
  const nextStep = useOnboardingStore((s) => s.nextStep)
  const prevStep = useOnboardingStore((s) => s.prevStep)
  const goToStep = useOnboardingStore((s) => s.goToStep)

  const isFirstStep = currentStep === 0
  const isLastStep = currentStep === totalSteps - 1

  const handleComplete = useCallback(() => {
    window.api.setOnboardingSeen().catch(() => {})
    closeOnboarding()
  }, [closeOnboarding])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        handleComplete()
      } else if (e.key === 'ArrowRight' && !isLastStep) {
        nextStep()
      } else if (e.key === 'ArrowLeft' && !isFirstStep) {
        prevStep()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, isFirstStep, isLastStep, nextStep, prevStep, handleComplete])

  if (!isOpen) return null

  const step = STEPS[currentStep]

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4">
      <div className="absolute inset-0 bg-black/20 backdrop-blur-sm" />

      <div className="relative w-full max-w-[520px] overflow-hidden glass-modal animate-fade-in">
        {/* Mockup illustration */}
        <div className="px-6 pt-6">{step.mockup}</div>

        {/* Text content */}
        <div className="px-8 pt-4 pb-5 text-center">
          <h2 className="text-lg font-semibold text-neutral-ink">{step.title}</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-text">{step.subtitle}</p>
        </div>

        {/* Footer: step dots + navigation */}
        <div className="flex items-center justify-between border-t border-[var(--glass-border)] px-8 py-4">
          {/* Step indicators */}
          <div className="flex items-center gap-1.5">
            {Array.from({ length: totalSteps }, (_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => goToStep(i)}
                className={`h-2 rounded-full transition-all ${
                  i === currentStep
                    ? 'w-5 bg-[var(--color-maek-red)]'
                    : 'w-2 bg-[var(--color-border-subtle)] hover:bg-[var(--color-muted-text)]'
                }`}
                aria-label={`Go to step ${i + 1}`}
              />
            ))}
          </div>

          {/* Navigation buttons */}
          <div className="flex items-center gap-2">
            {!isFirstStep ? (
              <Button
                className="focus-ring-red"
                type="button"
                variant="ghost"
                size="sm"
                onClick={prevStep}
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </Button>
            ) : null}

            {isLastStep ? (
              <Button className="focus-ring-red" type="button" size="sm" onClick={handleComplete}>
                Get Started
              </Button>
            ) : (
              <Button className="focus-ring-red" type="button" size="sm" onClick={nextStep}>
                Next
                <ArrowRight className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
