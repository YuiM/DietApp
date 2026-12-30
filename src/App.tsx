import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { today, useLocalStorage } from './storage'
import type { DailyActivity, ExerciseEntry, HealthSettings, MealEntry, MealPreset, Profile, QuickPrefs, ReminderSettings, SavedProduct, TargetAdjust, WeightEntry } from './types'
import { emptyPrefs } from './quickLog'
import { HEALTH_AUTH_VERSION, requestHealthAccess, saveWeightToHealth, syncHealth } from './health'
import type { BackupData } from './backup'
import Dashboard from './components/Dashboard'
import WeightView from './components/WeightView'
import MealView from './components/MealView'
import ExerciseView from './components/ExerciseView'
import SettingsView from './components/SettingsView'
import HealthSection from './components/HealthSection'
import DataSection from './components/DataSection'
import ReminderSection from './components/ReminderSection'
import AiSection from './components/AiSection'
import { applyReminders, remindersSupported } from './reminders'
import { recordState } from './reminderPlan'
import { useBackToBase } from './useBackToBase'

type Tab = 'home' | 'weight' | 'meal' | 'exercise' | 'settings'

const tabs: { id: Tab; label: string; icon: string }[] = [
  { id: 'home', label: 'ホーム', icon: '🏠' },
  { id: 'weight', label: '体重', icon: '⚖️' },
  { id: 'meal', label: '食事', icon: '🍚' },
  { id: 'exercise', label: '運動', icon: '🏃' },
  { id: 'settings', label: '設定', icon: '⚙️' },
]

const isTab = (v: unknown): v is Tab => tabs.some((t) => t.id === v)

export default function App() {
  const [profile, setProfile] = useLocalStorage<Profile | null>('diet.profile', null)
  const [weights, setWeights] = useLocalStorage<WeightEntry[]>('diet.weights', [])
  const [meals, setMeals] = useLocalStorage<MealEntry[]>('diet.meals', [])
  const [exercises, setExercises] = useLocalStorage<ExerciseEntry[]>('diet.exercises', [])
  const [activity, setActivity] = useLocalStorage<Record<string, DailyActivity>>('diet.activity', {})
  const [health, setHealth] = useLocalStorage<HealthSettings>('diet.health', {
    enabled: false,
    useActiveEnergy: true,
  })
  const [presets, setPresets] = useLocalStorage<MealPreset[]>('diet.presets', [])
  const [quickPrefs, setQuickPrefs] = useLocalStorage<QuickPrefs>('diet.quickPrefs', emptyPrefs())
  // 連続記録のお休みの日（D-021）。YYYY-MM-DD の一覧
  const [restDays, setRestDays] = useLocalStorage<string[]>('diet.restDays', [])
  const [apiKey, setApiKey] = useLocalStorage<string>('diet.apiKey', '')
  const [products, setProducts] = useLocalStorage<Record<string, SavedProduct>>('diet.products', {})
  const [reminders, setReminders] = useLocalStorage<ReminderSettings>('diet.reminders', {
    weight: { enabled: false, time: '07:30' },
    meal: { enabled: false, time: '20:00' },
  })
  const [tab, setTab] = useState<Tab>(profile ? 'home' : 'settings')
  // ホームの「昨日の食事を記録」で開く日（D-020）。タブバーで移ったときは今日に戻す
  const [mealDate, setMealDate] = useState<string | undefined>(undefined)
  useEffect(() => { window.scrollTo(0, 0) }, [tab])
  useBackToBase(tab, profile ? 'home' : 'settings', isTab, setTab)
  const useActiveEnergy = health.enabled && health.useActiveEnergy
  const adjustTarget = useCallback(
    (a: TargetAdjust | undefined) => setProfile((p) => p && { ...p, targetAdjust: a }),
    [setProfile],
  )
  // 消費カロリーの数え方（ヘルスケアの値を使うか）を切り替えたら、前の数え方で直した目標は外す（D-029 段階2）
  const staleAdjust = profile?.targetAdjust != null && profile.targetAdjust.activeEnergy !== useActiveEnergy
  useEffect(() => { if (staleAdjust) adjustTarget(undefined) }, [staleAdjust, adjustTarget])
  const [syncing, setSyncing] = useState(false)
  const [healthMessage, setHealthMessage] = useState<string | null>(null)

  // 同期処理から常に最新の値を参照するためのref
  const latest = useRef({ weights, activity, health })
  latest.current = { weights, activity, health }

  const runSync = useCallback(
    async (opts: { connect?: boolean; silent?: boolean } = {}) => {
      setSyncing(true)
      if (!opts.silent) setHealthMessage(null)
      try {
        const { weights: w, activity: a, health: h } = latest.current
        if (opts.connect || (h.authVersion ?? 1) < HEALTH_AUTH_VERSION) await requestHealthAccess()
        const result = await syncHealth(w, a, opts.connect ? undefined : h.lastSync)
        setWeights(() => result.weights)
        setActivity(() => result.activity)
        setHealth((prev) => ({ ...prev, enabled: true, authVersion: HEALTH_AUTH_VERSION, lastSync: new Date().toISOString() }))
        if (!opts.silent) {
          setHealthMessage(
            result.importedWeights > 0
              ? `体重を${result.importedWeights}件取り込みました`
              : '同期しました（新しい体重データはありません）',
          )
        }
      } catch (e) {
        setHealthMessage(`同期できませんでした: ${(e as Error).message}`)
      } finally {
        setSyncing(false)
      }
    },
    [setWeights, setActivity, setHealth],
  )

  // 起動時とアプリに戻ってきたときに自動同期
  useEffect(() => {
    if (!health.enabled) return
    runSync({ silent: true })
    const onVisible = () => document.visibilityState === 'visible' && runSync({ silent: true })
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [health.enabled, runSync])

  const sortedWeights = useMemo(
    () => [...weights].sort((a, b) => a.date.localeCompare(b.date)),
    [weights],
  )
  const currentWeight = sortedWeights.at(-1)?.weightKg ?? null

  // 記録した日は鳴らないリマインダー（D-012 段階2）：今日の記録の状態が変わったとき・日付が変わったときに予約し直す
  const [day, setDay] = useState(today)
  useEffect(() => {
    const onVisible = () => document.visibilityState === 'visible' && setDay(today())
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])
  const record = useMemo(() => recordState({ weights, meals, exercises, restDays }, day), [weights, meals, exercises, restDays, day])
  const restKey = record.restDates?.join(',') ?? ''
  const anyReminder = reminders.weight.enabled || reminders.meal.enabled
  useEffect(() => {
    if (!anyReminder || !remindersSupported()) return
    applyReminders(reminders, record).catch(() => {})
    // record は中身が同じなら予約し直さない（依存は中身の値で持つ）
  }, [anyReminder, reminders, record.date, record.weightToday, record.mealToday, record.streak, restKey])

  const resetAll = () => {
    setProfile(null)
    setWeights([])
    setMeals([])
    setExercises([])
    setActivity({})
    setHealth({ enabled: false, useActiveEnergy: true })
    setPresets([])
    setQuickPrefs(emptyPrefs())
    setRestDays([])
    setProducts({})
    setApiKey('')
    const off = { weight: { ...reminders.weight, enabled: false }, meal: { ...reminders.meal, enabled: false } }
    setReminders(off)
    applyReminders(off, record).catch(() => {})
    setTab('settings')
  }

  const importBackup = (b: BackupData) => {
    setProfile(b.profile)
    setWeights(b.weights)
    setMeals(b.meals)
    setExercises(b.exercises)
    setActivity(b.activity)
    if (b.presets) setPresets(b.presets)
    if (b.quickPrefs) setQuickPrefs(b.quickPrefs)
    if (b.restDays) setRestDays(b.restDays)
    if (b.products) setProducts(b.products)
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
        activity={activity}
        useActiveEnergy={useActiveEnergy}
        onAdjustTarget={adjustTarget}
        onSetPace={(kg) => setProfile((p) => p && { ...p, weeklyLossKg: kg })}
        setMeals={setMeals}
        presets={presets}
        setExercises={setExercises}
        quickPrefs={quickPrefs}
        setQuickPrefs={setQuickPrefs}
        restDays={restDays}
        setRestDays={setRestDays}
        onNavigate={(t, opts) => {
          setMealDate(opts?.date)
          setTab(t)
        }}
      />
    )
  } else if (tab === 'weight') {
    content = (
      <WeightView
        weights={sortedWeights}
        setWeights={setWeights}
        targetWeight={profile!.targetWeightKg}
        heightCm={profile!.heightCm}
        onRecorded={(date, kg) => {
          if (!health.enabled || !health.writeWeights) return
          saveWeightToHealth(date, kg).catch((e) =>
            setHealthMessage(`ヘルスケアに書き込めませんでした: ${(e as Error).message}`),
          )
        }}
      />
    )
  } else if (tab === 'meal') {
    content = <MealView initialDate={mealDate} meals={meals} setMeals={setMeals} presets={presets} setPresets={setPresets} apiKey={apiKey} onNeedKey={() => setTab('settings')} products={products} setProducts={setProducts} />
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
      <>
        <SettingsView
          profile={profile}
          currentWeight={currentWeight}
          onResetTarget={() => adjustTarget(undefined)}
          onSave={(p) => {
            const first = !profile
            setProfile(p)
            if (first) setTab(currentWeight ? 'home' : 'weight')
          }}
        />
        {profile && (
          <>
            <HealthSection
              settings={health}
              setSettings={setHealth}
              syncing={syncing}
              message={healthMessage}
              onConnect={() => runSync({ connect: true })}
              onSync={() => runSync()}
              onEnableWrite={async () => {
                try {
                  await requestHealthAccess()
                } catch (e) {
                  setHealthMessage(`許可を確認できませんでした: ${(e as Error).message}`)
                }
              }}
            />
            <ReminderSection settings={reminders} setSettings={setReminders} record={record} />
            <AiSection apiKey={apiKey} setApiKey={setApiKey} />
            <DataSection
              data={{ profile, weights, meals, exercises, activity, presets, products, quickPrefs, restDays }}
              onImport={importBackup}
              onReset={resetAll}
            />
          </>
        )}
      </>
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
            onClick={() => {
              setMealDate(undefined)
              setTab(t.id)
            }}
          >
            <span className="icon">{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}
