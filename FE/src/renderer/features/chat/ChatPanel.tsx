import { Header } from '@renderer/components/ui/header'

export function ChatPanel() {
  return (
    <div className="h-full flex flex-col bg-warm-concrete">
      <Header className="bg-warm-concrete">
        <span className="text-sm font-semibold text-neutral-ink">Ambient AI</span>
      </Header>
      <div className="flex-1 overflow-y-auto p-4">
        <p className="text-sm text-muted-text">AI chat will go here</p>
      </div>
    </div>
  )
}
