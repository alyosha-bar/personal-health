import { useState } from 'react'
import { FoodTab } from './components/FoodTab'
import { RunningTab } from './components/RunningTab'
import { StepsTab } from './components/StepsTab'
import { WorkoutTab } from './components/WorkoutTab'

type TabId = 'running' | 'steps' | 'food' | 'workouts'

const TABS: { id: TabId; label: string }[] = [
  { id: 'running', label: 'Running' },
  { id: 'steps', label: 'Steps' },
  { id: 'food', label: 'Food' },
  { id: 'workouts', label: 'Workouts' },
]

function App() {
  const [tab, setTab] = useState<TabId>('running')

  return (
    <main className="page">
      <header className="app-header">
        <span className="brand">personal-health</span>
        <nav className="tabs" role="tablist" aria-label="Sections">
          {TABS.map((item) => (
            <button
              key={item.id}
              role="tab"
              aria-selected={tab === item.id}
              className={tab === item.id ? 'active' : ''}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>

      {tab === 'running' && <RunningTab />}
      {tab === 'steps' && <StepsTab />}
      {tab === 'food' && <FoodTab />}
      {tab === 'workouts' && <WorkoutTab />}
    </main>
  )
}

export default App
