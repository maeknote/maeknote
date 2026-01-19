import { MainLayout } from '../layouts/MainLayout'

function App() {
  // Placeholder content for testing
  const longText = Array(50)
    .fill(0)
    .map(
      (_, i) =>
        `This is paragraph ${i + 1}. Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.`
    )
    .join('\n\n')

  return (
    <MainLayout
      sidebar={
        <div className="p-4">
          <h2 className="mb-4 text-lg font-semibold">Explorer</h2>
          <p className="text-sm text-gray-600">File tree will go here</p>
        </div>
      }
      editor={
        <div>
          <h1 className="mb-4 text-3xl font-bold">Editor</h1>
          <div className="prose max-w-none">
            {longText.split('\n\n').map((para, i) => (
              <p key={i} className="mb-4">
                {para}
              </p>
            ))}
          </div>
        </div>
      }
      gutter={
        <div className="p-4">
          <h2 className="mb-4 text-lg font-semibold">Ambient AI</h2>
          <p className="text-sm text-gray-600">AI chat will go here</p>
        </div>
      }
    />
  )
}

export default App

