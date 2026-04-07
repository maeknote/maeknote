import { useRef, useState, useCallback, type ReactElement } from 'react'
import { useTerminal } from './hooks/useTerminal'
import { useIsTerminalConnected, useTerminalId } from './stores/terminalStore'
import { TerminalToolbar } from './components/TerminalToolbar'
import './styles/terminal.css'

interface TerminalViewProps {
  visible: boolean
}

export function TerminalView({ visible }: TerminalViewProps): ReactElement {
  // Incrementing key forces full remount of the inner component (new PTY + xterm)
  const [instanceKey, setInstanceKey] = useState(0)

  const handleRestart = useCallback(() => {
    setInstanceKey((k) => k + 1)
  }, [])

  return (
    <div
      className="terminal-view-wrapper flex-1 min-h-0"
      style={
        visible
          ? undefined
          : { visibility: 'hidden', height: 0, overflow: 'hidden', position: 'absolute' }
      }
    >
      <TerminalInstance key={instanceKey} visible={visible} onRestart={handleRestart} />
    </div>
  )
}

function TerminalInstance({
  visible,
  onRestart
}: {
  visible: boolean
  onRestart: () => void
}): ReactElement {
  const containerRef = useRef<HTMLDivElement>(null)
  useTerminal(containerRef, visible)
  const isConnected = useIsTerminalConnected()
  const terminalId = useTerminalId()

  // Show toolbar only when terminal was connected but then disconnected (not during initial load)
  const showToolbar = terminalId !== null && !isConnected && visible

  return (
    <>
      <div ref={containerRef} className="terminal-container" />
      {showToolbar && <TerminalToolbar onRestart={onRestart} />}
    </>
  )
}
