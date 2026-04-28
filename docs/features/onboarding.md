# Onboarding Feature

> First-launch walkthrough modal that introduces new users to the app

---

## Overview

The onboarding feature shows a 5-step modal walkthrough on first launch. Step state is held in a Zustand store; the "seen" flag is persisted by the main process so the modal does not reappear on subsequent launches.

```
useInitializeOnboarding (mounted in MainLayout)
        │
        │   onboarding:getSeen (IPC)
        ▼
If seen=false → openOnboarding()
        │
        ▼
OnboardingModal (5 steps, prev / next / close)
        │
        │   onboarding:setSeen on close (IPC)
        ▼
Persisted state: never shown again
```

A development-only flag (`DEV_ALWAYS_SHOW_ONBOARDING` in `useInitializeOnboarding.ts`) forces the modal on every launch when set to `true`.

---

## IPC Channels

| Channel | Direction | Purpose |
|---------|-----------|---------|
| `onboarding:getSeen` | R → M | Read whether the user has completed onboarding |
| `onboarding:setSeen` | R → M | Mark onboarding as completed |

Both channels are namespaced in `src/shared/constants.ts` (`ONBOARDING_GET_SEEN`, `ONBOARDING_SET_SEEN`).

---

## File Structure

```
src/renderer/features/onboarding/
├── index.ts                          # Barrel export (OnboardingModal, useInitializeOnboarding)
├── components/
│   └── OnboardingModal.tsx           # 5-step portal-rendered modal with inline SVG mockups
├── hooks/
│   └── useInitializeOnboarding.ts    # Reads getSeen → openOnboarding on first launch
└── stores/
    └── onboardingStore.ts            # Zustand: isOpen, currentStep (0..4), nav actions
```

---

## Related Documents

- [AGENTS.md](../../AGENTS.md) — feature catalog
- [docs/features/settings.md](./settings.md) — About page links to the same Discord invite as the final onboarding step
