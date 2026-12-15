import type { DailyActivity, ExerciseEntry, MealEntry, MealType, WeightEntry } from './types'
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

/** 振り返りから出す「次の一手」（D-011）。title が行動、reason がその根拠の数字 */
export interface NextStep {
  kind: 'record' | 'meal-up' | 'over-target' | 'weekend-snack' | 'exercise-down' | 'keep'
  title: string
  reason: string
  /** その一手が関わる食事の区分（ホームのワンタップ記録で、同じ区分のときに1行出す。D-011 段階2） */
  mealType?: MealType
  /** ホームに出す短い言い方（今日の行動として） */
  todayHint?: string
}

export interface Review {
  streak: number
  thisWeek: WeekStats
  lastWeek: WeekStats
  next: NextStep | null
}

interface Input {
  weights: WeightEntry[]
  meals: MealEntry[]
  exercises: ExerciseEntry[]
  activity: Record<string, DailyActivity>
  useActiveEnergy: boolean
  /** 目標摂取カロリー。体重がまだなく出せないときは null（目標の要る規則は飛ばす。D-014） */
  target: number | null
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
  const target = input.target
  const withinTargetDays = target == null ? 0 : [...intakeByDay].filter(([d, k]) => k <= target + burnedOn(d, input)).length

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

/** 連続記録の状態（D-012）。days は今日（今日まだなら昨日）からさかのぼって何か記録した日が続いた日数 */
export interface StreakStatus {
  days: number
  recordedToday: boolean
}

export function streakStatus(
  input: Pick<Input, 'weights' | 'meals' | 'exercises'>,
  date = today(),
): StreakStatus {
  const days = new Set([
    ...input.weights.map((w) => w.date),
    ...input.meals.map((m) => m.date),
    ...input.exercises.map((e) => e.date),
  ])
  const recordedToday = days.has(date)
  let d = recordedToday ? date : addDays(date, -1)
  let n = 0
  while (days.has(d)) {
    n++
    d = addDays(d, -1)
  }
  return { days: n, recordedToday }
}

function streak(input: Input): number {
  return streakStatus(input).days
}

const mealLabel: Record<MealType, string> = { breakfast: '朝食', lunch: '昼食', dinner: '夕食', snack: '間食' }
const mealTypes: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack']
const fmt = (n: number) => Math.round(n).toLocaleString('ja-JP')
const weekDays = (end: string) => Array.from({ length: 7 }, (_, i) => addDays(end, -i))
/** 土日か（日付の文字列だけで決め、端末の時差に左右されない） */
const isWeekend = (date: string) => [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay())

/** その区分を食べた日の、1日あたりの平均 kcal（食べた日がなければ null） */
function avgByType(meals: MealEntry[], type: MealType): number | null {
  const byDay = new Map<string, number>()
  for (const m of meals) if (m.type === type) byDay.set(m.date, (byDay.get(m.date) ?? 0) + m.kcal)
  return byDay.size ? [...byDay.values()].reduce((s, k) => s + k, 0) / byDay.size : null
}

/** その区分でいちばんカロリーを取ったもの（合計 kcal の多い順の先頭） */
function biggestFood(meals: MealEntry[], type: MealType) {
  const sum = new Map<string, { kcal: number; count: number }>()
  for (const m of meals) {
    if (m.type !== type) continue
    const s = sum.get(m.name) ?? { kcal: 0, count: 0 }
    sum.set(m.name, { kcal: s.kcal + m.kcal, count: s.count + 1 })
  }
  const top = [...sum].sort((a, b) => b[1].kcal - a[1].kcal)[0]
  return top ? { name: top[0], ...top[1] } : null
}

/**
 * 今週と先週の差から、いちばん効きそうな行動を1つだけ選ぶ（規則で決める。上から順に当てはまったもの）。
 * 1. 記録が少ない → まず記録  2. 先週より増えた食事  3. 目標を超えた日に多い食事
 * 4. 土日の間食  5. 運動が減った  6. うまくいっている → 続ける
 */
export function nextStep(input: Input, thisWeek: WeekStats, lastWeek: WeekStats, end = today()): NextStep | null {
  if (thisWeek.recordedDays === 0) return null
  if (thisWeek.mealDays < 3) {
    return {
      kind: 'record',
      title: '今週は、まず食事を毎日1回だけ記録してみましょう',
      reason: `食事を記録した日は ${thisWeek.mealDays} / 7 日。3日分あると、何を変えればよいかが分かります。ホームの「ワンタップで記録」なら1タップです`,
    }
  }

  const days = weekDays(end)
  const inThis = new Set(days)
  const inLast = new Set(weekDays(addDays(end, -7)))
  const meals = input.meals.filter((m) => inThis.has(m.date))
  const lastMeals = input.meals.filter((m) => inLast.has(m.date))

  // 2. 先週より平均が 100 kcal 以上増えた食事（いちばん増えたもの）
  const ups = mealTypes
    .map((type) => {
      const now = avgByType(meals, type)
      const prev = avgByType(lastMeals, type)
      return { type, now, up: now != null && prev != null ? now - prev : 0 }
    })
    .filter((u) => u.up >= 100)
    .sort((a, b) => b.up - a.up)
  if (ups.length && (input.target == null || thisWeek.withinTargetDays < thisWeek.mealDays)) {
    const { type, now, up } = ups[0]
    const food = biggestFood(meals, type)
    return {
      kind: 'meal-up',
      mealType: type,
      todayHint: `今週の${mealLabel[type]}は先週より +${fmt(up)} kcal。今日の${mealLabel[type]}は軽めにしてみましょう`,
      title: `来週は${mealLabel[type]}を1日 ${fmt(up)} kcal 軽めに（先週なみに戻す）`,
      reason:
        `${mealLabel[type]}が先週より平均 +${fmt(up)} kcal（1日 ${fmt(now!)} kcal）。` +
        (food ? `いちばん多かったのは ${food.name}（${food.count}回・計 ${fmt(food.kcal)} kcal）` : ''),
    }
  }

  // 3. 目標を超えた日が半分以上：超えた日と目標内の日で差が大きい食事
  const intakeByDay = new Map<string, number>()
  for (const m of meals) intakeByDay.set(m.date, (intakeByDay.get(m.date) ?? 0) + m.kcal)
  const target = input.target
  const overDays = target == null ? [] : [...intakeByDay].filter(([d, k]) => k > target + burnedOn(d, input)).map(([d]) => d)
  if (overDays.length * 2 >= thisWeek.mealDays && overDays.length > 0) {
    const okDays = [...intakeByDay.keys()].filter((d) => !overDays.includes(d))
    const perDay = (ds: string[], type: MealType) =>
      ds.length ? meals.filter((m) => m.type === type && ds.includes(m.date)).reduce((s, m) => s + m.kcal, 0) / ds.length : 0
    const gaps = mealTypes
      .map((type) => ({ type, over: perDay(overDays, type), gap: perDay(overDays, type) - perDay(okDays, type) }))
      .sort((a, b) => (okDays.length ? b.gap - a.gap : b.over - a.over))
    const g = gaps[0]
    const food = biggestFood(meals.filter((m) => overDays.includes(m.date)), g.type)
    return {
      kind: 'over-target',
      mealType: g.type,
      todayHint: `目標を超えた日は${mealLabel[g.type]}が多め（平均 ${fmt(g.over)} kcal）。今日の${mealLabel[g.type]}を見直してみましょう`,
      title: `目標を超えた日は${mealLabel[g.type]}が多め。${mealLabel[g.type]}を見直すのがいちばん近道です`,
      reason:
        `目標を超えた日は ${overDays.length} / ${thisWeek.mealDays} 日。その日の${mealLabel[g.type]}は平均 ${fmt(g.over)} kcal` +
        (okDays.length ? `（目標内の日は ${fmt(g.over - g.gap)} kcal）` : '') +
        (food ? `。多かったのは ${food.name}（${food.count}回）` : ''),
    }
  }

  // 4. 土日の間食が平日より 150 kcal 以上多い
  const snackPerDay = (weekend: boolean) => {
    const ds = days.filter((d) => isWeekend(d) === weekend && intakeByDay.has(d))
    return ds.length ? meals.filter((m) => m.type === 'snack' && ds.includes(m.date)).reduce((s, m) => s + m.kcal, 0) / ds.length : null
  }
  const weekendSnack = snackPerDay(true)
  const weekdaySnack = snackPerDay(false)
  if (weekendSnack != null && weekdaySnack != null && weekendSnack - weekdaySnack >= 150) {
    return {
      kind: 'weekend-snack',
      mealType: 'snack',
      todayHint: `間食は土日に多め（1日平均 ${fmt(weekendSnack)} kcal）。おやつは決めた量にしてみましょう`,
      title: '間食は土日に多め。週末のおやつを決めた量にしてみましょう',
      reason: `間食は土日が1日平均 ${fmt(weekendSnack)} kcal、平日は ${fmt(weekdaySnack)} kcal`,
    }
  }

  // 5. 運動・活動の消費が先週より 3割以上・200 kcal 以上減った
  if (lastWeek.burned - thisWeek.burned >= 200 && thisWeek.burned < lastWeek.burned * 0.7) {
    const lastEx = input.exercises.filter((e) => inLast.has(e.date))
    const counts = new Map<string, number>()
    for (const e of lastEx) counts.set(e.name, (counts.get(e.name) ?? 0) + 1)
    const top = [...counts].sort((a, b) => b[1] - a[1])[0]
    return {
      kind: 'exercise-down',
      title: top ? `先週よくしていた ${top[0]} を、今週も1回入れてみましょう` : '今週は体を動かす時間を1回足してみましょう',
      reason: `運動・活動の消費が先週より -${fmt(lastWeek.burned - thisWeek.burned)} kcal（${fmt(thisWeek.burned)} kcal）`,
    }
  }

  return {
    kind: 'keep',
    title: 'この調子です。いまの食べ方を来週も続けましょう',
    reason: (input.target == null ? `食事を記録した日は ${thisWeek.mealDays} / 7 日` : `目標内だった日は ${thisWeek.withinTargetDays} / ${thisWeek.mealDays} 日`) +
      (thisWeek.avgIntake != null && lastWeek.avgIntake != null && thisWeek.avgIntake < lastWeek.avgIntake
        ? `。平均摂取は先週より -${fmt(lastWeek.avgIntake - thisWeek.avgIntake)} kcal`
        : ''),
  }
}

export function weeklyReview(input: Input): Review {
  const end = today()
  const thisWeek = week(end, input)
  const lastWeek = week(addDays(end, -7), input)
  return { streak: streak(input), thisWeek, lastWeek, next: nextStep(input, thisWeek, lastWeek, end) }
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
