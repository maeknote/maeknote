# Updater Feature

> Auto-update banner backed by main-process update lifecycle state

---

## Overview

The updater feature shows a fixed bottom-right banner when an update is available, downloading, downloaded, or has errored. The main process owns the canonical update lifecycle and persists it; the renderer hydrates a Zustand mirror on launch and subscribes to state-change events.

Only official builds update themselves. `electron-builder.release.cjs` puts the feed from `brand.json` into the package as `app-update.yml`; without that file (`npm run dev`, `npm run build:mac`, forks) `updatesEnabled()` in `src/main/updater.ts` is false, the state is always `disabled`, no update server is contacted, and About says the build does not update itself.

```
useAutoUpdate (mounted in MainLayout)
        │
        │   update:state:get  (one-shot hydration)
        ▼
useUpdaterStore.applyPersistedState
        │
        │   update:state:changed (push subscription)
        ▼
UpdateBanner renders when:
  hydrated && !hiddenForSession && bannerVisible &&
  status ∈ { available, checking, downloading, downloaded, error }
```

User actions on the banner round-trip through the main process so persistence stays authoritative:

| Action                                  | Flow                                                                                               |
| --------------------------------------- | -------------------------------------------------------------------------------------------------- |
| **Update now**                          | `checkForUpdatesNow()` → `update:check` → patch state with result                                  |
| **Later**                               | `deferUpdate()` → patch `userDecision: 'deferred'`, `bannerVisible: false`, set `hiddenForSession` |
| **Restart to Update** (when downloaded) | `restartToUpdate()` → `update:installNow`                                                          |
| **Retry** (on error)                    | Same as **Update now**                                                                             |

`hiddenForSession` is reset every launch so a deferred update reappears on the next session.

---

## IPC Channels

All channels live under the `update:` namespace in `src/shared/constants.ts`.

| Channel                | Direction | Purpose                                             |
| ---------------------- | --------- | --------------------------------------------------- |
| `update:state:get`     | R → M     | Read persisted update state                         |
| `update:state:set`     | R → M     | Patch persisted update state, return new full state |
| `update:state:changed` | M → R     | Push notification when persisted state changes      |
| `update:check`         | R → M     | Trigger an immediate update check                   |
| `update:installNow`    | R → M     | Quit and install a downloaded update                |

---

## File Structure

```
src/renderer/features/updater/
├── index.ts                       # Barrel export
├── components/
│   └── UpdateBanner.tsx           # Fixed bottom-right banner (action / defer / restart)
├── hooks/
│   └── useAutoUpdate.ts           # Hydrates store from main, subscribes to state changes
└── stores/
    └── updaterStore.ts            # Zustand mirror of PersistedUpdateState + session-scoped hiddenForSession
```

---

## Related Documents

- [docs/RELEASE.md](../RELEASE.md) — release procedure and auto-update mechanism
- [AGENTS.md](../../AGENTS.md) — feature catalog
