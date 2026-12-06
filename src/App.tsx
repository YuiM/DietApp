import { useMemo, useState } from 'react'
import { useLocalStorage } from './storage'
import type { ExerciseEntry, MealEntry, Profile, WeightEntry } from './types'
import Dashboard from './components/Dashboard'
import WeightView from './components/WeightView'
import MealView from './components/MealView'
import ExerciseView from './components/ExerciseView'
import SettingsView from './components/SettingsView'

type Tab = 'home' | 'weight' | 'meal' | 'exercise' | 'settings'

const tabs: { id: Tab; label: string; icon: string }[] = [
  { id: 'home', label: 'ホーム', icon: '🏠' },
  { id: 'weight', label: '体重', icon: '⚖️' },
  { id: 'meal', label: '食事', icon: '🍚' },
  { id: 'exercise', label: '運動', icon: '🏃' },
  { id: 'settings', label: '設定', icon: '⚙️' },
]

export default function App() {
  const [profile, setProfile] = useLocalStorage<Profile | null>('diet.profile', null)
  const [weights, setWeights] = useLocalStorage<WeightEntry[]>('diet.weights', [])
  const [meals, setMeals] = useLocalStorage<MealEntry[]>('diet.meals', [])
  const [exercises, setExercises] = useLocalStorage<ExerciseEntry[]>('diet.exercises', [])
  const [tab, setTab] = useState<Tab>(profile ? 'home' : 'settings')

  const sortedWeights = useMemo(
    () => [...weights].sort((a, b) => a.date.localeCompare(b.date)),
    [weights],
  )
  const currentWeight = sortedWeights.at(-1)?.weightKg ?? null

  const resetAll = () => {
    setProfile(null)
    setWeights([])
    setMeals([])
    setExercises([])
    setTab('settings')
  }

  let content
  if (!profile && tab !== 'settings') {
    content = (
      <div className="card empty">
        <p>まずは設定画面でプロフィールを登録してください。</p>
        <button className="primary" onClick={() => setTab('settings')}>設定へ</button>
      </div>
    )
  } else if (tab === 'home') {
    content = (
      <Dashboard
        profile={profile!}
        weights={sortedWeights}
        currentWeight={currentWeight}
        meals={meals}
        exercises={exercises}
        onNavigate={setTab}
      />
    )
  } else if (tab === 'weight') {
    content = (
      <WeightView
        weights={sortedWeights}
        setWeights={setWeights}
        targetWeight={profile!.targetWeightKg}
        heightCm={profile!.heightCm}
      />
    )
  } else if (tab === 'meal') {
    content = <MealView meals={meals} setMeals={setMeals} />
  } else if (tab === 'exercise') {
    content = (
      <ExerciseView
        exercises={exercises}
        setExercises={setExercises}
        weightKg={currentWeight ?? profile!.targetWeightKg}
      />
    )
  } else {
    content = (
      <SettingsView
        profile={profile}
        currentWeight={currentWeight}
        onSave={(p) => {
          const first = !profile
          setProfile(p)
          if (first) setTab(currentWeight ? 'home' : 'weight')
        }}
        onReset={resetAll}
      />
    )
  }

  return (
    <div className="app">
      <header className="header">
        <h1>{tab === 'home' ? 'ダイエット記録' : tabs.find((t) => t.id === tab)?.label}</h1>
      </header>
      <main className="main">{content}</main>
      <nav className="tabbar">
        {tabs.map((t) => (
          <button
            key={t.id}
            className={t.id === tab ? 'active' : ''}
            onClick={() => setTab(t.id)}
          >
            <span className="icon">{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}
