import { Header } from '@renderer/components/ui/header'

export function Editor() {
  // Placeholder content for testing
  const longText = Array(50)
    .fill(0)
    .map(
      (_, i) =>
        `This is paragraph ${i + 1}. Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.`
    )
    .join('\n\n')

  return (
    <div className="h-full flex flex-col bg-paper-white">
      <Header className="bg-paper-white">
        <div className="flex items-center gap-3 text-neutral-ink">
          <span className="text-sm font-semibold">Document.md</span>
          <span className="text-xs text-muted-text">Draft</span>
        </div>
      </Header>
      <div className="flex-1 overflow-y-auto p-8 text-neutral-ink">
        <div className="prose max-w-none">
          {longText.split('\n\n').map((para, i) => (
            <p key={i} className="mb-4">
              {para}
            </p>
          ))}
        </div>
      </div>
    </div>
  )
}
