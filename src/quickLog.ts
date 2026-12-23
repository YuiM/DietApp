import type { ExerciseEntry, MealEntry, MealPreset, MealType, QuickPrefs } from './types'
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
  if (hour < 4) return 'snack' // 深夜（0〜3時）は朝食ではなく間食
  if (hour < 10) return 'breakfast'
  if (hour < 15) return 'lunch'
  if (hour < 21) return 'dinner'
  return 'snack'
}

/**
 * 最初に選ぶ食事の区分。時計どおりの区分に、少し遅れた食事の猶予を足す（D-007 第3段階）：
 * - 21時以降でも、今日の夕食がまだなら「夕食」（夜遅い夕食が間食に入らないように）
 * - 15時台でも、今日の昼食がまだなら「昼食」
 * 朝食は抜く人が多いので猶予を付けない
 */
export function suggestedMealType(hour: number, done: Set<MealType>): MealType {
  const base = mealTypeAt(hour)
  if (base === 'snack' && hour >= 21 && !done.has('dinner')) return 'dinner'
  if (base === 'dinner' && hour < 16 && !done.has('lunch')) return 'lunch'
  return base
}

export interface QuickItem {
  name: string
  kcal: number
  /** ピン留めした候補（いつも先頭） */
  pinned?: boolean
}

export interface QuickSuggestions {
  /** 前回のこの食事（同じ区分の、今日より前でいちばん新しい日）の組み合わせ。2品以上のときだけ */
  lastSet: { date: string; items: QuickItem[]; kcal: number } | null
  /** この区分でよく食べるもの（直近の日数内の回数順。同数なら新しい順）。kcal は最後に記録した値 */
  frequent: QuickItem[]
}

/** 何日前までの記録から「よく食べるもの」を数えるか */
export const FREQUENT_DAYS = 30

/** 1つの区分にピン留めできる数 */
export const PIN_LIMIT = 4

export const emptyPrefs = (): QuickPrefs => ({ pinned: {}, hidden: {} })

export function quickSuggestions(
  meals: MealEntry[],
  type: MealType,
  date: string,
  limit = 4,
  prefs: QuickPrefs = emptyPrefs(),
): QuickSuggestions {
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
  // ピン留めは先頭に（kcal は最後に記録した値があればそれ）。外したものとピン留めしたものは回数順から除く
  const pins = (prefs.pinned?.[type] ?? []).slice(0, PIN_LIMIT)
  const pinnedNames = new Set(pins.map((p) => p.name))
  const hidden = new Set(prefs.hidden?.[type] ?? [])
  const pinned = pins.map((p) => ({ name: p.name, kcal: stats.get(p.name)?.kcal ?? p.kcal, pinned: true }))
  const ranked = [...stats]
    .filter(([name]) => !pinnedNames.has(name) && !hidden.has(name))
    .sort(([, a], [, b]) => b.count - a.count || b.last.localeCompare(a.last) || b.order - a.order)
    .slice(0, Math.max(0, limit - pinned.length))
    .map(([name, s]) => ({ name, kcal: s.kcal }))

  return { lastSet, frequent: [...pinned, ...ranked] }
}

/** ピン留めする／外す（D-007 第4段階）。ピン留めすると「外した」からは戻す。上限を超えるときは古いピンから外す */
export function togglePin(prefs: QuickPrefs, type: MealType, item: QuickItem): QuickPrefs {
  const pins = prefs.pinned?.[type] ?? []
  const next = pins.some((p) => p.name === item.name)
    ? pins.filter((p) => p.name !== item.name)
    : [...pins, { name: item.name, kcal: item.kcal }].slice(-PIN_LIMIT)
  return {
    pinned: { ...prefs.pinned, [type]: next },
    hidden: { ...prefs.hidden, [type]: (prefs.hidden?.[type] ?? []).filter((n) => n !== item.name) },
  }
}

/** 候補から外す（ピン留めも外す）。記録そのものは消さない */
export function hideItem(prefs: QuickPrefs, type: MealType, name: string): QuickPrefs {
  const hidden = prefs.hidden?.[type] ?? []
  return {
    pinned: { ...prefs.pinned, [type]: (prefs.pinned?.[type] ?? []).filter((p) => p.name !== name) },
    hidden: { ...prefs.hidden, [type]: hidden.includes(name) ? hidden : [...hidden, name] },
  }
}

/** この区分で外した候補をすべて戻す */
export function unhideAll(prefs: QuickPrefs, type: MealType): QuickPrefs {
  return { ...prefs, hidden: { ...prefs.hidden, [type]: [] } }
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

/**
 * セットを、いま選んでいる区分に合う順に並べる（D-007 第3段階）。
 * 1. この区分で直近 FREQUENT_DAYS 日に食べた回数（セットの品ごとの合計）が多い順
 * 2. 同じなら、ほかの区分で食べた回数が少ない順（朝のセットは夕食では後ろへ）
 * 3. それも同じなら登録順
 */
export function rankPresets<P extends { items: { name: string }[] }>(
  presets: P[],
  meals: MealEntry[],
  type: MealType,
  date: string,
): P[] {
  const since = addDays(date, -FREQUENT_DAYS)
  const here = new Map<string, number>()
  const other = new Map<string, number>()
  for (const m of meals) {
    if (m.date < since || m.date > date) continue
    const map = m.type === type ? here : other
    map.set(m.name, (map.get(m.name) ?? 0) + 1)
  }
  const score = (p: P, map: Map<string, number>) => p.items.reduce((s, i) => s + (map.get(i.name) ?? 0), 0)
  return presets
    .map((p, i) => ({ p, i, here: score(p, here), other: score(p, other) }))
    .sort((a, b) => b.here - a.here || a.other - b.other || a.i - b.i)
    .map((x) => x.p)
}

/** 1日の食事の順番（間食は最後に回す：いつ食べても「このあと」に取っておく分として扱う） */
const MEAL_ORDER: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack']

/** 記録が少ない人の、目標カロリーの配分の目安 */
const DEFAULT_SHARE: Record<MealType, number> = { breakfast: 0.25, lunch: 0.35, dinner: 0.3, snack: 0.1 }

/** ふだんの量を何日前までの記録から出すか */
export const ALLOWANCE_DAYS = 14

/** ふだんの量を自分の記録から出すのに要る、食事を記録した日数 */
export const ALLOWANCE_MIN_DAYS = 3

export interface MealAllowance {
  /** この食事に使える目安（今日の残り − このあとの食事のふだんの量）。マイナスもあり */
  kcal: number
  /** 今日の残り（目標 + 運動 − 摂取） */
  remaining: number
  /** このあとに取っておく分（まだ記録していない、後の区分） */
  reserve: { type: MealType; kcal: number }[]
  /** ふだんの量を自分の記録から出したか（false は目標の配分の目安） */
  personal: boolean
}

const round10 = (n: number) => Math.round(n / 10) * 10

/**
 * この食事に使える目安（D-018）。今日の残りから、このあとまだ食べる食事（今日まだ記録していない、後の区分）の
 * ふだんの量を取っておいた残り。ふだんの量は直近 ALLOWANCE_DAYS 日（今日を除く）の
 * 「その区分の合計 ÷ 食事を記録した日数」（抜く日が多い区分は小さくなる）。記録した日が
 * ALLOWANCE_MIN_DAYS 日未満なら、目標カロリーの配分（朝25%・昼35%・夕30%・間食10%）で代わりにする
 */
export function mealAllowance(
  meals: MealEntry[],
  type: MealType,
  date: string,
  remaining: number,
  target: number,
): MealAllowance {
  const since = addDays(date, -ALLOWANCE_DAYS)
  const past = meals.filter((m) => m.date >= since && m.date < date)
  const days = new Set(past.map((m) => m.date)).size
  const personal = days >= ALLOWANCE_MIN_DAYS
  const usual = (t: MealType) =>
    personal
      ? round10(past.filter((m) => m.type === t).reduce((s, m) => s + m.kcal, 0) / days)
      : round10(target * DEFAULT_SHARE[t])
  const done = loggedTypes(meals, date)
  const reserve = MEAL_ORDER.slice(MEAL_ORDER.indexOf(type) + 1)
    .filter((t) => !done.has(t))
    .map((t) => ({ type: t, kcal: usual(t) }))
    .filter((r) => r.kcal > 0)
  return { kcal: remaining - reserve.reduce((s, r) => s + r.kcal, 0), remaining, reserve, personal }
}

/** 目安がこれより少ないときは「ほとんど残っていない」とだけ出し、候補ごとの「目安超え」は付けない */
export const ALLOWANCE_LOW = 100

/** 目安はふだんの量からの見積もりなので、これより小さい超え方には印を付けない */
export const OVER_MARGIN = 50

/** 候補が目安を何 kcal 超えるか（超えない・わずか・目安が少なすぎて比べない ときは 0） */
export function overAllowance(kcal: number, allowance: MealAllowance | null): number {
  if (!allowance || allowance.kcal < ALLOWANCE_LOW) return 0
  const over = kcal - allowance.kcal
  return over >= OVER_MARGIN ? over : 0
}

/** 目安に収まる候補（D-022） */
export interface FitPick {
  /** セットのときはその名前 */
  presetName?: string
  items: QuickItem[]
  kcal: number
  /** 直近 FREQUENT_DAYS 日に、この区分で食べた日数 */
  count: number
}

/** 目安に対してこれより軽いもの（コーヒーだけ など）は、食事の代わりとしてはすすめない */
export const FIT_MIN_SHARE = 0.2

/**
 * この食事の目安に収まるものを、自分の記録から1つ選ぶ（D-022）。候補は
 * - 直近 FREQUENT_DAYS 日（今日を除く）にこの区分で実際に食べた組み合わせ（1日分をまとめて1つ。kcal は最後に食べた日の値）
 * - 登録したセット（ほかの区分でだけ食べているものは除く：朝のセットを夕食にすすめない）
 * 一品ずつではなく組み合わせで見るのは、味噌汁だけ・ごはんだけをすすめないため。
 * 食べた日数が多い順、同じなら目安に近い（しっかり食べられる）順、それも同じなら新しい順
 */
export function fitSuggestion(
  meals: MealEntry[],
  presets: MealPreset[],
  type: MealType,
  date: string,
  allowance: MealAllowance | null,
  prefs: QuickPrefs = emptyPrefs(),
): FitPick | null {
  if (!allowance || allowance.kcal < ALLOWANCE_LOW) return null
  const since = addDays(date, -FREQUENT_DAYS)
  const here = new Map<string, QuickItem[]>()
  const other = new Map<string, QuickItem[]>()
  for (const m of meals) {
    if (m.date < since || m.date >= date) continue
    const map = m.type === type ? here : other
    const key = m.type === type ? m.date : `${m.date} ${m.type}`
    map.set(key, [...(map.get(key) ?? []), { name: m.name, kcal: m.kcal }])
  }
  const sum = (items: QuickItem[]) => items.reduce((s, i) => s + i.kcal, 0)
  const keyOf = (items: { name: string }[]) => JSON.stringify(items.map((i) => i.name).sort())
  const daysWith = (map: Map<string, QuickItem[]>, items: { name: string }[]) =>
    [...map.values()].filter((day) => items.every((i) => day.some((d) => d.name === i.name))).length

  const picks: (FitPick & { last: string })[] = []
  const presetKeys = new Set<string>()
  for (const p of presets) {
    if (p.items.length === 0) continue
    presetKeys.add(keyOf(p.items))
    const count = daysWith(here, p.items)
    if (count === 0 && daysWith(other, p.items) > 0) continue
    picks.push({ presetName: p.name, items: p.items, kcal: sum(p.items), count, last: '' })
  }
  const hidden = new Set(prefs.hidden?.[type] ?? [])
  const combos = new Map<string, FitPick & { last: string }>()
  for (const [day, items] of [...here].sort(([a], [b]) => a.localeCompare(b))) {
    const key = keyOf(items)
    if (presetKeys.has(key) || items.some((i) => hidden.has(i.name))) continue
    combos.set(key, { items, kcal: sum(items), count: (combos.get(key)?.count ?? 0) + 1, last: day })
  }
  picks.push(...combos.values())

  const best = picks
    .filter((p) => p.kcal <= allowance.kcal && p.kcal >= allowance.kcal * FIT_MIN_SHARE)
    .sort((a, b) => b.count - a.count || b.kcal - a.kcal || b.last.localeCompare(a.last))[0]
  if (!best) return null
  const { last: _last, ...pick } = best
  return pick
}
