import { Component, type ErrorInfo, type ReactNode } from 'react'
import { recordViewFault } from '../diagnostics/diagnostics'

interface ViewErrorBoundaryProps {
  /**
   * Stable identity of the view (e.g. `editor:<sessionId>` or `preview:<paneId>`).
   * Changing this remounts the boundary and clears a prior failure, so it must be
   * tied to view/session identity — never to file path or body content, which
   * would reset the boundary on every keystroke or reload.
   */
  resetKey: string
  /** Human-readable view label recorded with the fault (not a file path). */
  viewLabel: string
  /** Fallback renderer. `retry` bumps an explicit retry generation to remount. */
  fallback: (context: { error: Error; retry: () => void }) => ReactNode
  children: ReactNode
}

interface ViewErrorBoundaryState {
  error: Error | null
  /** Explicit retry generation. Only a user retry increments this. */
  retryGeneration: number
  /** The resetKey captured when the current failure was recorded. */
  failedForKey: string | null
}

/**
 * Isolates a single swappable view. A render or commit-effect error inside the
 * subtree is caught here instead of unmounting the whole app (the whiteout
 * spread path). The surrounding session/autosave/popup owner and sibling views
 * stay mounted; only this region shows a fallback.
 *
 * Reset policy (see whiteout-architecture-review.md condition 1): the boundary
 * clears its failure when `resetKey` changes (the view identity itself changed)
 * or when the user explicitly retries. It does not auto-recover on content
 * changes, and it never flushes drafts on error cleanup.
 */
export class ViewErrorBoundary extends Component<ViewErrorBoundaryProps, ViewErrorBoundaryState> {
  state: ViewErrorBoundaryState = {
    error: null,
    retryGeneration: 0,
    failedForKey: null
  }

  static getDerivedStateFromError(error: unknown): Partial<ViewErrorBoundaryState> {
    return { error: error instanceof Error ? error : new Error('The view failed unexpectedly.') }
  }

  static getDerivedStateFromProps(
    props: ViewErrorBoundaryProps,
    state: ViewErrorBoundaryState
  ): Partial<ViewErrorBoundaryState> | null {
    // The view identity changed (different session/pane): clear any failure.
    if (state.error && state.failedForKey !== null && state.failedForKey !== props.resetKey) {
      return { error: null, failedForKey: null }
    }
    return null
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    this.setState({ failedForKey: this.props.resetKey })
    recordViewFault(
      this.props.viewLabel,
      error instanceof Error ? error : new Error('The view failed unexpectedly.'),
      info.componentStack ?? undefined
    )
  }

  private retry = (): void => {
    // Explicit user retry: bump the generation and remount the subtree.
    this.setState((state) => ({
      error: null,
      failedForKey: null,
      retryGeneration: state.retryGeneration + 1
    }))
  }

  render(): ReactNode {
    const { error } = this.state
    if (error) {
      return this.props.fallback({ error, retry: this.retry })
    }
    // Remount the subtree on an explicit retry so a transient failure clears.
    return (
      <div key={this.state.retryGeneration} className="contents">
        {this.props.children}
      </div>
    )
  }
}
