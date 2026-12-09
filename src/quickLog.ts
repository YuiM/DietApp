import type { ExerciseEntry, MealEntry, MealType } from './types'
import { addDays } from './storage'

/** ホームからワンタップで記録するための候補（食事タブを開かずに済ませる） */

export const mealTypes: { id: MealType; label: string }[] = [
  { id: 'breakfast', label: '朝食' },
  { id: 'lunch', label: '昼食' },
  { id: 'dinner', label: '夕食' },
  { id: 'snack', label: '間食' },
]

export const mealLabel = (t: MealType) => mealTypes.find((m) => m.id === t)!.label

/** いまの時刻に合う食事の区分 */
export function mealTypeAt(hour: number): MealType {
  if (hour < 10) return 'breakfast'
  if (hour < 15) return 'lunch'
  if (hour < 21) return 'dinner'
  return 'snack'
}

export interface QuickItem {
  name: string
  kcal: number
}

export interface QuickSuggestions {
  /** 前回のこの食事（同じ区分の、今日より前でいちばん新しい日）の組み合わせ。2品以上のときだけ */
  lastSet: { date: string; items: QuickItem[]; kcal: number } | null
  /** この区分でよく食べるもの（直近の日数内の回数順。同数なら新しい順）。kcal は最後に記録した値 */
  frequent: QuickItem[]
}

/** 何日前までの記録から「よく食べるもの」を数えるか */
export const FREQUENT_DAYS = 30

export function quickSuggestions(meals: MealEntry[], type: MealType, date: string, limit = 4): QuickSuggestions {
  const since = addDays(date, -FREQUENT_DAYS)
  const past = meals.filter((m) => m.type === type && m.date < date)

  // 前回の組み合わせ
  const lastDate = past.reduce<string | null>((d, m) => (d === null || m.date > d ? m.date : d), null)
  const lastItems = lastDate ? past.filter((m) => m.date === lastDate).map(({ name, kcal }) => ({ name, kcal })) : []
  const lastSet =
    lastItems.length >= 2 ? { date: lastDate!, items: lastItems, kcal: lastItems.reduce((s, i) => s + i.kcal, 0) } : null

  // よく食べるもの（今日の分も数える：今日2回目の間食なども候補に出す）
  const recent = meals.filter((m) => m.type === type && m.date >= since && m.date <= date)
  const stats = new Map<string, { count: number; last: string; kcal: number; order: number }>()
  recent.forEach((m, order) => {
    const s = stats.get(m.name)
    if (!s) stats.set(m.name, { count: 1, last: m.date, kcal: m.kcal, order })
    else {
      s.count++
      // 同じ日なら後から入れた記録を新しいとみなす
      if (m.date >= s.last) {
        s.last = m.date
        s.kcal = m.kcal
        s.order = order
      }
    }
  })
  const frequent = [...stats]
    .sort(([, a], [, b]) => b.count - a.count || b.last.localeCompare(a.last) || b.order - a.order)
    .slice(0, limit)
    .map(([name, s]) => ({ name, kcal: s.kcal }))

  return { lastSet, frequent }
}

/** その日にどの食事を記録したか */
export function loggedTypes(meals: MealEntry[], date: string): Set<MealType> {
  return new Set(meals.filter((m) => m.date === date).map((m) => m.type))
}

/** その日、その区分で記録済みの食べ物の名前（候補に「記録済み」を出すため） */
export function loggedNames(meals: MealEntry[], type: MealType, date: string): Set<string> {
  return new Set(meals.filter((m) => m.date === date && m.type === type).map((m) => m.name))
}

export interface QuickExercise {
  name: string
  minutes: number
  kcal: number
}

/**
 * ホームからワンタップで記録する運動の候補。直近 FREQUENT_DAYS 日（今日を含む）の回数順、同数なら新しい順。
 * 時間と kcal は、その種目を最後に記録したときの値（「前回と同じ」）
 */
export function quickExercises(exercises: ExerciseEntry[], date: string, limit = 2): QuickExercise[] {
  const since = addDays(date, -FREQUENT_DAYS)
  const stats = new Map<string, { count: number; last: string; order: number; minutes: number; kcal: number }>()
  exercises.forEach((e, order) => {
    if (e.date < since || e.date > date) return
    const s = stats.get(e.name)
    if (!s) stats.set(e.name, { count: 1, last: e.date, order, minutes: e.minutes, kcal: e.kcal })
    else {
      s.count++
      if (e.date >= s.last) Object.assign(s, { last: e.date, order, minutes: e.minutes, kcal: e.kcal })
    }
  })
  return [...stats]
    .sort(([, a], [, b]) => b.count - a.count || b.last.localeCompare(a.last) || b.order - a.order)
    .slice(0, limit)
    .map(([name, s]) => ({ name, minutes: s.minutes, kcal: s.kcal }))
}
