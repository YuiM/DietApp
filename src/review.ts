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

/** 先週の「次の一手」をやってみた結果（D-017）。done は数字で見て、できたかどうか */
export interface StepOutcome {
  step: NextStep
  done: boolean
  /** 結果の数字（例：「夕食 1日 900 → 650 kcal（-250 kcal）」） */
  result: string
}

export interface Review {
  streak: number
  thisWeek: WeekStats
  lastWeek: WeekStats
  next: NextStep | null
  /** 1週間前に出していた一手と、この1週間の結果（1週間前に一手が出せなかった・「続ける」だったときは null） */
  prev: StepOutcome | null
}

interface Input {
  weights: WeightEntry[]
  meals: MealEntry[]
  exercises: ExerciseEntry[]
  activity: Record<string, DailyActivity>
  useActiveEnergy: boolean
  /** 目標摂取カロリー。体重がまだなく出せないときは null（目標の要る規則は飛ばす。D-014） */
  target: number | null
  /** お休みの日（D-021。連続記録を切らずに越える日） */
  restDays?: string[]
  /** 体重を保つ目標への切り替えをすすめているか（D-041。この間は、食べる量を減らす一手を出さない） */
  switchToKeep?: boolean
}

/** その日の運動・活動の消費 (kcal) */
export function burnedOn(date: string, { exercises, activity, useActiveEnergy }: Pick<Input, 'exercises' | 'activity' | 'useActiveEnergy'>) {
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
  /** 今日がお休みの日か（D-021。記録しなくても連続は切れない） */
  restToday: boolean
  /** 今日より前で最後に記録した日（D-020。記録がなければ null） */
  lastDate: string | null
  /**
   * 昨日だけ記録が抜けていて、おとといまで2日以上続いていたとき、昨日の分を記録すると何日連続に戻るか（D-020）。
   * 1日の抜けだけを対象にする（長い抜けを埋めさせると、記録が「つじつま合わせ」になるため）
   */
  repair: { date: string; days: number } | null
}

/** お休みの日は「前のお休みから7日あける」（週に1回まで。D-021） */
export const REST_GAP_DAYS = 7

/**
 * その日をお休みの日にできるか（D-021）。前後 6日以内にほかのお休みがあればできない。
 * 記録のある日はお休みにしない（お休みは「記録できない日」のためのもの）
 */
export function canRest(restDays: readonly string[], date: string): boolean {
  return !restDays.some((r) => r !== date && Math.abs(daysBetween(r, date)) < REST_GAP_DAYS)
}

/**
 * 保存しておくお休みの日を整える（重複を除き、日付順・新しい 60件まで）。
 * 「7日に1回」を満たさないものは古い順に見て間引く（細工したバックアップで連続を作れないように。確認役の指摘）
 */
export function normalizeRestDays(restDays: readonly string[]): string[] {
  const kept: string[] = []
  for (const d of [...new Set(restDays)].sort()) {
    const last = kept.at(-1)
    if (last == null || daysBetween(last, d) >= REST_GAP_DAYS) kept.push(d)
  }
  return kept.slice(-60)
}

export function streakStatus(
  input: Pick<Input, 'weights' | 'meals' | 'exercises' | 'restDays'>,
  date = today(),
): StreakStatus {
  const days = new Set([
    ...input.weights.map((w) => w.date),
    ...input.meals.map((m) => m.date),
    ...input.exercises.map((e) => e.date),
  ])
  // お休みの日（D-021）は連続を切らずに越える。ただし日数には数えない（記録した日だけを数える）
  const rest = new Set((input.restDays ?? []).filter((d) => !days.has(d)))
  const recordedToday = days.has(date)
  const runFrom = (from: string) => {
    let d = from
    let n = 0
    while (days.has(d) || rest.has(d)) {
      if (days.has(d)) n++
      d = addDays(d, -1)
    }
    return n
  }
  const n = runFrom(recordedToday ? date : addDays(date, -1))
  const lastDate = [...days].filter((d) => d < date).sort().pop() ?? null
  const yesterday = addDays(date, -1)
  const before = days.has(yesterday) || rest.has(yesterday) ? 0 : runFrom(addDays(date, -2))
  const repair = before >= 2 ? { date: yesterday, days: before + 1 + (recordedToday ? 1 : 0) } : null
  return { days: n, recordedToday, restToday: rest.has(date), lastDate, repair }
}

/** a から b まで何日あるか（YYYY-MM-DD 同士） */
export function daysBetween(a: string, b: string): number {
  const t = (s: string) => {
    const [y, m, d] = s.split('-').map(Number)
    return Date.UTC(y, m - 1, d)
  }
  return Math.round((t(b) - t(a)) / 86400000)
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

  // 目標よりずっと少ない（2割以上）ときは「この調子」と言わない（D-029、確認役の指摘と同じ種類）。
  // 今日の食べかけと、1食しか記録していない日（書き忘れが多い）は入れずに見る
  if (target != null) {
    const past = [...intakeByDay].filter(([d]) => d !== today())
    const full = past.filter(([d]) => new Set(meals.filter((m) => m.date === d && m.type !== 'snack').map((m) => m.type)).size >= 2)
    const avg = (list: [string, number][]) => list.reduce((s, [, k]) => s + k, 0) / list.length
    if (full.length >= 3 && avg(full) < target * 0.8) {
      return {
        kind: 'keep',
        title: '食べた量が目標よりかなり少なめです。書き忘れがなければ、目標までは食べて大丈夫です',
        reason: `2食以上を記録した日の平均は1日 ${fmt(avg(full))} kcal、目標は ${fmt(target)} kcal`,
      }
    }
    // 少ないのが食べた量なのか記録なのか分からない。どちらとも言わず、記録をすすめる
    if (full.length < 3 && past.length > 0 && avg(past) < target * 0.8) {
      return {
        kind: 'keep',
        title: '食べたものを1日2食以上記録すると、目標に合っているかが分かります',
        reason: `この1週間で2食以上を記録した日は ${full.length}日です（今日を除く）`,
      }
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

/** その区分の、土日（weekend=true）または平日の1日あたりの kcal（食事を記録した日で割る。記録した日がなければ null） */
function perDayOf(meals: MealEntry[], days: string[], type: MealType, weekend?: boolean): number | null {
  const mealDays = new Set(meals.map((m) => m.date))
  const ds = days.filter((d) => mealDays.has(d) && (weekend == null || isWeekend(d) === weekend))
  return ds.length ? meals.filter((m) => m.type === type && ds.includes(m.date)).reduce((s, m) => s + m.kcal, 0) / ds.length : null
}

/**
 * 1週間前に出した一手（step）を、この1週間（end まで）で守れたかを数字で見る（D-017）。
 * 「続ける」は結果を出さない（毎週同じ言葉になるため）。この1週間に記録がなければ null
 */
export function stepOutcome(input: Input, step: NextStep, thisWeek: WeekStats, lastWeek: WeekStats, end = today()): StepOutcome | null {
  if (thisWeek.recordedDays === 0) return null
  const inThis = weekDays(end)
  const inLast = weekDays(addDays(end, -7))
  const meals = input.meals.filter((m) => inThis.includes(m.date))
  const lastMeals = input.meals.filter((m) => inLast.includes(m.date))
  const change = (before: number, after: number, unit = 'kcal') =>
    `${fmt(before)} → ${fmt(after)} ${unit}（${after - before > 0 ? '+' : after - before < 0 ? '-' : '±'}${fmt(Math.abs(after - before))} ${unit}）`

  switch (step.kind) {
    case 'record':
      return {
        step,
        done: thisWeek.mealDays >= 3,
        result: `食事を記録した日 ${lastWeek.mealDays} → ${thisWeek.mealDays} 日`,
      }
    case 'meal-up':
    case 'over-target': {
      const type = step.mealType!
      const now = avgByType(meals, type)
      const before = avgByType(lastMeals, type)
      if (now == null || before == null) return null
      return { step, done: now <= before - 50, result: `${mealLabel[type]} 1日 ${change(before, now)}` }
    }
    case 'weekend-snack': {
      const now = perDayOf(meals, inThis, 'snack', true)
      const before = perDayOf(lastMeals, inLast, 'snack', true)
      if (now == null || before == null) return null
      return { step, done: now <= before - 50, result: `土日の間食 1日 ${change(before, now)}` }
    }
    case 'exercise-down':
      return {
        step,
        done: thisWeek.burned > lastWeek.burned,
        result: `運動・活動の消費 ${change(lastWeek.burned, thisWeek.burned)}`,
      }
    case 'keep':
      return null
  }
}

/** 同じ一手が2週続き、先週の分ができなかったとき、量ではなく「置き換え」の言い方にする（D-011 の言い回し） */
function rephrase(next: NextStep, prev: StepOutcome | null, input: Input, end: string): NextStep {
  if (!prev || prev.done || prev.step.kind !== next.kind || prev.step.mealType !== next.mealType) return next
  if (next.mealType && next.kind !== 'record') {
    const inThis = new Set(weekDays(end))
    const food = biggestFood(input.meals.filter((m) => inThis.has(m.date)), next.mealType)
    const label = mealLabel[next.mealType]
    return {
      ...next,
      title: food
        ? `量を減らすのが難しければ、${label}の ${food.name} を週に1回だけ軽いものに置き換えてみましょう`
        : `量を減らすのが難しければ、${label}を週に1回だけ軽いものに置き換えてみましょう`,
      todayHint: food ? `今日の${label}は、${food.name} の代わりに軽いものにしてみませんか` : next.todayHint,
      reason: `先週と同じ一手です。${next.reason}`,
    }
  }
  if (next.kind === 'record') {
    return {
      ...next,
      title: '記録の時間を1つ決めましょう。リマインダー（設定）を食事の時間に合わせると、記録した日は鳴りません',
      reason: `先週と同じ一手です。${next.reason}`,
    }
  }
  return { ...next, reason: `先週と同じ一手です。${next.reason}` }
}

const switchStep: NextStep = {
  kind: 'keep',
  title: '体重を保つ目標に切り替えましょう',
  reason: 'いまの目標は、体重を減らすための量です。ホームのいちばん上のボタンで切り替えられます',
}

export function weeklyReview(input: Input): Review {
  const end = today()
  const thisWeek = week(end, input)
  const lastWeek = week(addDays(end, -7), input)
  // 1週間前の時点で出していた一手（その日までの記録だけで決まる）と、その結果
  const prevEnd = addDays(end, -7)
  const prevStep = nextStep(input, lastWeek, week(addDays(end, -14), input), prevEnd)
  const prev = prevStep ? stepOutcome(input, prevStep, thisWeek, lastWeek, end) : null
  const next = nextStep(input, thisWeek, lastWeek, end)
  if (input.switchToKeep) {
    // できなかった「軽めに」を蒸し返さない。記録が少ない人への「まず記録」は、そのまま出す
    return { streak: streak(input), thisWeek, lastWeek, next: next && next.kind !== 'record' ? switchStep : next, prev: prev?.done ? prev : null }
  }
  return { streak: streak(input), thisWeek, lastWeek, next: next && rephrase(next, prev, input, end), prev }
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
