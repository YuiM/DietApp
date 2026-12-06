import type { DailyActivity, ExerciseEntry, MealEntry, WeightEntry } from './types'
import { addDays, today } from './storage'

export interface WeekStats {
  recordedDays: number
  mealDays: number
  avgIntake: number | null
  withinTargetDays: number
  burned: number
  avgWeight: number | null
  avgSleepMin: number | null
  topFoods: { name: string; count: number }[]
}

export interface Review {
  streak: number
  thisWeek: WeekStats
  lastWeek: WeekStats
}

interface Input {
  weights: WeightEntry[]
  meals: MealEntry[]
  exercises: ExerciseEntry[]
  activity: Record<string, DailyActivity>
  useActiveEnergy: boolean
  target: number
}

function burnedOn(date: string, { exercises, activity, useActiveEnergy }: Input) {
  const a = activity[date]
  if (useActiveEnergy && a?.activeKcal != null) return a.activeKcal
  return exercises.filter((e) => e.date === date).reduce((s, e) => s + e.kcal, 0)
}

function week(end: string, input: Input): WeekStats {
  const days = Array.from({ length: 7 }, (_, i) => addDays(end, -i))
  const inRange = new Set(days)
  const meals = input.meals.filter((m) => inRange.has(m.date))
  const weights = input.weights.filter((w) => inRange.has(w.date))
  const exercisesDays = new Set(input.exercises.filter((e) => inRange.has(e.date)).map((e) => e.date))

  const intakeByDay = new Map<string, number>()
  for (const m of meals) intakeByDay.set(m.date, (intakeByDay.get(m.date) ?? 0) + m.kcal)

  const recorded = new Set([...intakeByDay.keys(), ...weights.map((w) => w.date), ...exercisesDays])
  const intakes = [...intakeByDay.values()]
  const withinTargetDays = [...intakeByDay].filter(([d, k]) => k <= input.target + burnedOn(d, input)).length

  const sleeps = days.map((d) => input.activity[d]?.sleepMin).filter((m): m is number => m != null && m > 0)

  const counts = new Map<string, number>()
  for (const m of meals) counts.set(m.name, (counts.get(m.name) ?? 0) + 1)

  return {
    recordedDays: recorded.size,
    mealDays: intakeByDay.size,
    avgIntake: intakes.length ? Math.round(intakes.reduce((s, k) => s + k, 0) / intakes.length) : null,
    withinTargetDays,
    burned: days.reduce((s, d) => s + burnedOn(d, input), 0),
    avgSleepMin: sleeps.length ? Math.round(sleeps.reduce((s, m) => s + m, 0) / sleeps.length) : null,
    avgWeight: weights.length ? weights.reduce((s, w) => s + w.weightKg, 0) / weights.length : null,
    topFoods: [...counts]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name, count]) => ({ name, count })),
  }
}

/** 今日（記録がなければ昨日）からさかのぼって、何か記録した日が続いた日数 */
function streak(input: Input): number {
  const days = new Set([
    ...input.weights.map((w) => w.date),
    ...input.meals.map((m) => m.date),
    ...input.exercises.map((e) => e.date),
  ])
  let d = today()
  if (!days.has(d)) d = addDays(d, -1)
  let n = 0
  while (days.has(d)) {
    n++
    d = addDays(d, -1)
  }
  return n
}

export function weeklyReview(input: Input): Review {
  const end = today()
  return { streak: streak(input), thisWeek: week(end, input), lastWeek: week(addDays(end, -7), input) }
}

const badges: [number, string][] = [
  [100, '🏆 100日連続'],
  [30, '🥇 30日連続'],
  [14, '🥈 2週間連続'],
  [7, '🥉 1週間連続'],
  [3, '🔥 3日連続'],
]

export function streakBadge(n: number): string | null {
  return badges.find(([d]) => n >= d)?.[1] ?? null
}
