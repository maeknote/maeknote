# Onboarding Feature

> First-launch walkthrough modal that introduces new users to the app

---

## Overview

The onboarding feature shows a 5-step modal walkthrough on first launch. Step state is held in a Zustand store; the "seen" flag is persisted by the main process so the modal does not reappear on subsequent launches.

First workspace creation also seeds a guide folder from `resources/onboarding-guide/Maek Note Guide` into the new workspace. The seed files are regular Markdown notes and double as reusable product/blog source content.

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

The first-workspace bootstrap path is separate:

```
WorkspaceStartupGate
        │
        │   workspace:createInitial (IPC)
        ▼
main creates workspace folder
        │
        ├─ initMaek(workspacePath)
        ├─ seedOnboardingGuide(workspacePath)
        └─ scanDirectory(workspacePath)
```

Guide seeding is best-effort. If the bundled guide source cannot be found or copied, workspace creation continues and logs a warning.

A development-only flag (`DEV_ALWAYS_SHOW_ONBOARDING` in `useInitializeOnboarding.ts`) forces the modal on every launch when set to `true`.

---

## IPC Channels

| Channel              | Direction | Purpose                                        |
| -------------------- | --------- | ---------------------------------------------- |
| `onboarding:getSeen` | R → M     | Read whether the user has completed onboarding |
| `onboarding:setSeen` | R → M     | Mark onboarding as completed                   |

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

resources/onboarding-guide/
└── Maek Note Guide/                  # Markdown files copied into the first workspace

src/main/onboarding/
└── guideSeeder.ts                    # Resolves packaged/dev guide path and copies it
```

---

## Related Documents

- [AGENTS.md](../../AGENTS.md) — feature catalog
- [docs/features/settings.md](./settings.md) — About page links to the same Discord invite as the final onboarding step
