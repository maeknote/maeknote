import './App.css'

function App() {
  return (
    <div className="app-container">
      <header className="hero-section">
        <h1 className="brand-title">MAEK</h1>
        <p className="brand-subtitle">The AI-Native Context Engine</p>
        
        <div className="status-badge">
          <span className="status-dot"></span>
          <span>System Initialized</span>
        </div>
      </header>

      <div className="action-area">
        <p className="instruction">Waiting for user context...</p>
      </div>
    </div>
  )
}

export default App
