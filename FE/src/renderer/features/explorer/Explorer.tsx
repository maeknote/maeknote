import { Header } from '@renderer/components/ui/header'

export function Explorer() {
  return (
    <div className="h-full flex flex-col">
      <Header className="bg-fog-grey pl-[72px]">
        <span className="text-sm font-semibold text-neutral-ink">Explorer</span>
      </Header>
      <div className="flex-1 overflow-y-auto p-4">
        <p className="text-sm text-muted-text">File tree will go here</p>
      </div>
    </div>
  )
}
