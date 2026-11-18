import { createDragDropManager } from 'dnd-core'
import { HTML5Backend } from 'react-dnd-html5-backend'
import { recordDiagnostic } from '@renderer/shared/diagnostics/diagnostics'

let manager: ReturnType<typeof createDragDropManager> | undefined

/** One manager per renderer; provider unmounts cannot replace its identity. */
export function getTreeDndManager(): ReturnType<typeof createDragDropManager> {
  if (!manager) {
    manager = createDragDropManager(HTML5Backend)
    const backend = manager.getBackend()
    for (const operation of ['setup', 'teardown'] as const) {
      const original = backend[operation].bind(backend)
      backend[operation] = () => {
        recordDiagnostic({ category: 'tree-dnd', message: operation })
        try {
          original()
        } catch (error) {
          recordDiagnostic({ category: 'tree-dnd', message: 'backend-lifecycle-failed' })
          throw error
        }
      }
    }
  }
  return manager
}
