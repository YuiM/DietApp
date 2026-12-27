import type { ExerciseEntry, MealEntry, ReminderSettings, WeightEntry } from './types'
import { streakStatus } from './review'
import { addDays } from './storage'

/**
 * 記録した日は鳴らないリマインダーの予約計画（D-012 段階2）。
 * 毎日くり返しの通知は「今日はもう記録した」を知る方法がないため、
 * 今日から DAYS 日分を1日ずつ予約し、記録が変わるたび・起動のたびに予約し直す。
 */
export const REMINDER_DAYS = 14

const KIND_BASE = { weight: 100, meal: 200 } as const
type Kind = keyof typeof KIND_BASE

/** 以前の「毎日くり返し」の通知の id（予約し直すときに一緒に消す） */
const LEGACY_IDS = [1, 2]

/** 予約し直すときに取り消す id（以前のくり返し分と、日ごとの分すべて） */
export function allReminderIds(): number[] {
  const ids = [...LEGACY_IDS]
  for (const base of Object.values(KIND_BASE)) {
    for (let i = 0; i < REMINDER_DAYS; i++) ids.push(base + i)
  }
  return ids
}

export interface RecordState {
  date: string
  weightToday: boolean
  mealToday: boolean
  /** 今日もう何か（体重・食事・運動のどれか）を記録したか */
  recordedToday: boolean
  /** 今日まだのときは昨日までの連続日数、記録済みなら今日を含む日数 */
  streak: number
  /** 今日以降のお休みの日（D-021。その日は鳴らさない） */
  restDates?: string[]
}

export function recordState(
  input: { weights: WeightEntry[]; meals: MealEntry[]; exercises: ExerciseEntry[]; restDays?: string[] },
  date: string,
): RecordState {
  const streak = streakStatus(input, date)
  return {
    date,
    weightToday: input.weights.some((w) => w.date === date),
    mealToday: input.meals.some((m) => m.date === date),
    recordedToday: streak.recordedToday,
    streak: streak.days,
    restDates: (input.restDays ?? []).filter((d) => d >= date).sort(),
  }
}

export interface PlannedReminder {
  id: number
  title: string
  body: string
  at: Date
}

const titles: Record<Kind, string> = {
  weight: '体重を記録しましょう ⚖️',
  meal: '今日の食事を記録しましょう 🍚',
}

function body(kind: Kind, isToday: boolean, state: RecordState): string {
  // 今日の分だけは連続日数がわかる（明日以降は今日記録するかで変わるので一般的な文にする）
  if (isToday && state.recordedToday) {
    // もう今日の分は数えているので、「記録すると+1日」とは言わない（D-031）
    return `🔥 今日の記録で${state.streak}日連続です。${kind === 'weight' ? '体重' : '食事'}も記録しておきましょう。`
  }
  if (isToday && state.streak > 0) {
    return `🔥 ${state.streak}日連続で記録中。今日も1つ記録すると${state.streak + 1}日になります。`
  }
  return kind === 'weight'
    ? '朝のうちに体重を測っておくと、変化がわかりやすくなります。'
    : 'まだ記録していない食事があれば入力しておきましょう。'
}

/**
 * 予約する通知の一覧。
 * - 今日の分：その種類をもう記録していれば予約しない（体重は体重、食事は食事の記録で判断）。時刻を過ぎていれば予約しない
 * - 明日以降：毎日予約しておき、その日に記録したら予約し直しで消える
 * - お休みの日（D-021）：その日は鳴らさない
 */
export function planReminders(settings: ReminderSettings, state: RecordState, now: Date): PlannedReminder[] {
  const out: PlannedReminder[] = []
  for (const kind of Object.keys(KIND_BASE) as Kind[]) {
    const item = settings[kind]
    if (!item.enabled) continue
    const [hour, minute] = item.time.split(':').map(Number)
    if (!Number.isInteger(hour) || !Number.isInteger(minute)) continue
    const recordedToday = kind === 'weight' ? state.weightToday : state.mealToday
    for (let i = 0; i < REMINDER_DAYS; i++) {
      if (i === 0 && recordedToday) continue
      const day = addDays(state.date, i)
      if (state.restDates?.includes(day)) continue
      const [y, m, d] = day.split('-').map(Number)
      const at = new Date(y, m - 1, d, hour, minute)
      if (at.getTime() <= now.getTime()) continue
      out.push({ id: KIND_BASE[kind] + i, title: titles[kind], body: body(kind, i === 0, state), at })
    }
  }
  return out
}
