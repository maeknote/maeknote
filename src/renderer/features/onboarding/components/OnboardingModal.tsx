import type { ReactElement } from 'react'
import { useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, ArrowLeft } from 'lucide-react'
import { Button } from '@renderer/shared/components'
import { useOnboardingStore, useOnboardingOpen, useOnboardingStep } from '../stores/onboardingStore'

// Use the same Discord link as Settings > About page
const DISCORD_INVITE_URL = 'https://discord.com/invite/Ep5mv4fTxA'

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
      <rect x="108" y="0" width="196" height="140" fill="#FFFFFF" />
      {/* Tab bar */}
      <rect x="108" y="0" width="196" height="20" fill="#F9F9F8" />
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
      {/* Chat panel */}
      <rect x="312" y="0" width="88" height="140" rx="0" fill="#F2F1EE" />
      <rect x="320" y="10" width="32" height="6" rx="2" fill="#9ca3af" opacity="0.3" />
      {/* Chat bubbles */}
      <rect x="336" y="30" width="56" height="16" rx="6" fill="#C04E3E" opacity="0.15" />
      <rect x="340" y="35" width="48" height="3" rx="1" fill="#C04E3E" opacity="0.2" />
      <rect x="340" y="40" width="32" height="3" rx="1" fill="#C04E3E" opacity="0.2" />
      <rect x="320" y="54" width="56" height="24" rx="6" fill="#FFFFFF" />
      <rect x="324" y="59" width="48" height="3" rx="1" fill="#6B7280" opacity="0.2" />
      <rect x="324" y="65" width="40" height="3" rx="1" fill="#6B7280" opacity="0.2" />
      <rect x="324" y="71" width="44" height="3" rx="1" fill="#6B7280" opacity="0.2" />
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

function MockupChat(): ReactElement {
  return (
    <svg
      width="100%"
      height="140"
      viewBox="0 0 400 140"
      fill="none"
      className="rounded-lg overflow-hidden"
    >
      <rect width="400" height="140" rx="8" fill="#F2F1EE" />
      {/* Header */}
      <rect x="0" y="0" width="400" height="24" fill="#F2F1EE" />
      <rect x="16" y="8" width="60" height="8" rx="3" fill="#171717" opacity="0.15" />
      {/* Provider badges */}
      <rect x="300" y="6" width="40" height="12" rx="4" fill="#C04E3E" opacity="0.12" />
      <rect x="306" y="9" width="28" height="6" rx="2" fill="#C04E3E" opacity="0.3" />
      {/* User message */}
      <rect x="160" y="34" width="224" height="24" rx="10" fill="#C04E3E" opacity="0.12" />
      <rect x="172" y="41" width="140" height="4" rx="1" fill="#C04E3E" opacity="0.25" />
      <rect x="172" y="48" width="80" height="4" rx="1" fill="#C04E3E" opacity="0.25" />
      {/* AI response */}
      <rect x="16" y="66" width="280" height="40" rx="10" fill="#FFFFFF" />
      <rect x="28" y="74" width="200" height="4" rx="1" fill="#6B7280" opacity="0.3" />
      <rect x="28" y="82" width="240" height="4" rx="1" fill="#6B7280" opacity="0.3" />
      <rect x="28" y="90" width="160" height="4" rx="1" fill="#6B7280" opacity="0.3" />
      {/* Input area */}
      <rect
        x="16"
        y="114"
        width="368"
        height="18"
        rx="8"
        fill="#FFFFFF"
        stroke="#E5E5E5"
        strokeWidth="1"
      />
      <rect x="28" y="120" width="100" height="5" rx="2" fill="#9ca3af" opacity="0.2" />
      {/* Send button */}
      <circle cx="370" cy="123" r="6" fill="#C04E3E" opacity="0.3" />
      {/* Outer border */}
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

function MockupTerminal(): ReactElement {
  return (
    <svg
      width="100%"
      height="140"
      viewBox="0 0 400 140"
      fill="none"
      className="rounded-lg overflow-hidden"
    >
      <rect width="400" height="140" rx="8" fill="#1a1a1a" />
      {/* Terminal header */}
      <rect x="0" y="0" width="400" height="22" fill="#252321" />
      <circle cx="14" cy="11" r="4" fill="#FF5F56" opacity="0.6" />
      <circle cx="26" cy="11" r="4" fill="#FFBD2E" opacity="0.6" />
      <circle cx="38" cy="11" r="4" fill="#27C93F" opacity="0.6" />
      <rect x="160" y="7" width="80" height="8" rx="3" fill="#FFFFFF" opacity="0.1" />
      {/* Prompt line */}
      <rect x="16" y="32" width="8" height="10" rx="1" fill="#27C93F" opacity="0.7" />
      <rect x="28" y="34" width="120" height="6" rx="2" fill="#FFFFFF" opacity="0.5" />
      {/* Agent output */}
      <rect x="16" y="50" width="200" height="5" rx="1" fill="#C04E3E" opacity="0.5" />
      <rect x="16" y="60" width="300" height="4" rx="1" fill="#FFFFFF" opacity="0.2" />
      <rect x="16" y="68" width="260" height="4" rx="1" fill="#FFFFFF" opacity="0.2" />
      <rect x="16" y="76" width="280" height="4" rx="1" fill="#FFFFFF" opacity="0.2" />
      {/* Code block */}
      <rect x="28" y="88" width="240" height="4" rx="1" fill="#7DD3FC" opacity="0.3" />
      <rect x="28" y="96" width="180" height="4" rx="1" fill="#7DD3FC" opacity="0.3" />
      <rect x="28" y="104" width="220" height="4" rx="1" fill="#7DD3FC" opacity="0.3" />
      {/* Cursor blink */}
      <rect x="16" y="118" width="8" height="10" rx="1" fill="#27C93F" opacity="0.7" />
      <rect x="28" y="120" width="6" height="6" rx="1" fill="#FFFFFF" opacity="0.6" />
      {/* Outer border */}
      <rect
        x="0.5"
        y="0.5"
        width="399"
        height="139"
        rx="7.5"
        stroke="#333"
        strokeWidth="1"
        fill="none"
      />
    </svg>
  )
}

function DiscordLogo({ className }: { className?: string }): ReactElement {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
    </svg>
  )
}

function MockupCommunity(): ReactElement {
  return (
    <svg
      width="100%"
      height="140"
      viewBox="0 0 400 140"
      fill="none"
      className="rounded-lg overflow-hidden"
    >
      <rect width="400" height="140" rx="8" fill="#5865F2" opacity="0.06" />
      {/* Discord logo centered */}
      <g transform="translate(164, 20)">
        <rect width="72" height="72" rx="18" fill="#5865F2" opacity="0.12" />
        <g transform="translate(12, 14)">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="#5865F2" opacity="0.7">
            <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.095 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
          </svg>
        </g>
      </g>
      {/* User avatars row */}
      <circle cx="140" cy="114" r="10" fill="#C04E3E" opacity="0.15" />
      <circle cx="162" cy="114" r="10" fill="#5865F2" opacity="0.15" />
      <circle cx="184" cy="114" r="10" fill="#27C93F" opacity="0.15" />
      <circle cx="200" cy="114" r="8" fill="#FFBD2E" opacity="0.15" />
      <circle cx="216" cy="114" r="10" fill="#C04E3E" opacity="0.1" />
      <circle cx="238" cy="114" r="10" fill="#5865F2" opacity="0.1" />
      <circle cx="260" cy="114" r="10" fill="#27C93F" opacity="0.1" />
      {/* Outer border */}
      <rect
        x="0.5"
        y="0.5"
        width="399"
        height="139"
        rx="7.5"
        stroke="#5865F2"
        strokeWidth="1"
        opacity="0.15"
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
    title: 'Welcome to MaekNote',
    subtitle: 'AI-native, local-first productivity tool for your notes, files, and ideas.'
  },
  {
    mockup: <MockupWorkspace />,
    title: 'Workspace & Files',
    subtitle:
      'Organize notes in local workspaces with a markdown editor, file explorer, and database tables.'
  },
  {
    mockup: <MockupChat />,
    title: 'AI Chat',
    subtitle:
      'Chat with AI models inside the app. Bring your own keys for Anthropic, OpenAI, or Google.'
  },
  {
    mockup: <MockupTerminal />,
    title: 'AI Agent in Terminal',
    subtitle:
      'Run AI coding agents like Claude Code in the built-in terminal to generate code and manage files.'
  },
  {
    mockup: <MockupCommunity />,
    title: 'Join Our Community',
    subtitle: 'Connect with other users, share feedback, and stay updated on new features.'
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

  const handleDiscordJoin = useCallback(() => {
    window.open(DISCORD_INVITE_URL, '_blank')
  }, [])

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

          {/* Discord CTA (last step only) */}
          {isLastStep ? (
            <button
              type="button"
              onClick={handleDiscordJoin}
              className="mt-4 inline-flex items-center gap-2 rounded-lg border border-[#5865F2]/20 bg-[#5865F2]/5 px-5 py-2.5 text-sm font-medium text-[#5865F2] transition-colors hover:bg-[#5865F2]/10"
            >
              <DiscordLogo className="h-4 w-4" />
              Join Discord Community
            </button>
          ) : null}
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
              <Button type="button" variant="ghost" size="sm" onClick={prevStep}>
                <ArrowLeft className="h-4 w-4" />
                Back
              </Button>
            ) : null}

            {isLastStep ? (
              <Button type="button" size="sm" onClick={handleComplete}>
                Get Started
              </Button>
            ) : (
              <Button type="button" size="sm" onClick={nextStep}>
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
