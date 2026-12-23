# File watcher

Reports changes in the open folders to the windows that show them. Watching runs in a separate process, so a
folder with many files does not slow down the app, and a crash of the watcher does not take the app with it.

```
fileWatcherWorker.ts       watches the disk with chokidar, one process for each open folder
        │  single events
        ▼
UtilityProcessWatchService starts and restarts these processes, one session for each window
        │
        ▼
EventDam                   collects events for a moment, drops those that cancel out,
        │                  and checks deletions against the disk
        │
        ▼
ThrottledEmitter           sends lists of changes, and reports "busy" when there are many
        │
        ▼
callbacks of the window    onTreeChanges, onContentChanged, onStatus
```

| File                                                                                   | What it does                                                                                                   |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| [`index.ts`](./index.ts)                                                               | `UtilityProcessWatchService`: `start`, `updateScope`, `stop`, `stopAll`                                        |
| [`../../workers/fileWatcherWorker.ts`](../../workers/fileWatcherWorker.ts)             | The code of the separate process                                                                               |
| [`../watchPolicy.ts`](../watchPolicy.ts)                                               | Decides what to watch. In a large folder that is only the top level, the open files, and the expanded folders. |
| [`../eventDam.ts`](../eventDam.ts), [`../throttledEmitter.ts`](../throttledEmitter.ts) | Turn many single events into few lists                                                                         |

## What it handles

- **The process crashes.** It is started again, with a longer wait each time. After too many crashes the
  window learns that watching has stopped.
- **The folder disappears,** for example because a drive was removed. The service does not report every file
  as deleted. It checks for the folder every few seconds and goes on when it is back.
- **Too many events arrive at once.** The service drops them and asks the window to read the folder again.
- **The system has no watchers left.** The service watches less and reports `degraded`.

## Use it elsewhere

`EventDam` and `ThrottledEmitter` need only Node. The service itself needs `utilityProcess` from Electron, and
the worker is a separate entry point of the build (see `electron.vite.config.ts`). The tests `watch-service`,
`watch-worker`, `watch-plan`, `event-dam`, and `throttled-emitter` in `tests/unit/` show how each part is
used.
