import type { ExerciseEntry, MealEntry, WeightEntry } from './types'
import { addDays } from './storage'
import { daysBetween, streakStatus } from './review'

/**
 * 続き具合（D-024）：端末内の記録から、どれだけ続いているかを数える。見るのは本人だけで、外へは送らない。
 * 「記録した日」と「お休みの日」の数え方は、連続記録（review.ts の streakStatus）と同じにする
 */

/** 帯で見せる週の数 */
export const WEEKS = 5
/** これより記録した日が少ないうちは出さない（帯にも数字にもならないため） */
const MIN_DAYS = 3

export interface DayCell {
  date: string
  state: 'on' | 'rest' | 'off' | 'future' | 'before'
  /** 左（前の日）・右（次の日）と帯がつながるか */
  left: boolean
  right: boolean
  today: boolean
}

export interface Continuity {
  /** 記録した日の合計 */
  total: number
  /** 直近30日（今日まだなら昨日まで）。はじめて30日たっていない人は、はじめてからの日数 */
  recent: { days: number; of: number }
  /** その前の30日に記録した日数。60日たっていなければ null */
  previous: number | null
  /** いまの連続と、これまででいちばん長い連続 */
  current: number
  longest: number
  /** 途切れたあと、また記録を始めた回数 */
  returns: number
  /** お休みの日のおかげで連続がつながった回数 */
  bridged: number
  /** この4週間で、ほかの曜日よりはっきり抜けている曜日（0＝日曜。同じ回数なら2つまで、土・日の順） */
  weakDays: { weekdays: number[]; missed: number } | null
  /** 日曜はじまりの週ごとの帯（古い順） */
  weeks: DayCell[][]
}

interface Input {
  weights: WeightEntry[]
  meals: MealEntry[]
  exercises: ExerciseEntry[]
  restDays?: string[]
}

/** 曜日（日付の文字列だけで決め、端末の時差に左右されない） */
const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()

export function continuity(input: Input, today: string): Continuity | null {
  const days = new Set([...input.weights, ...input.meals, ...input.exercises].map((e) => e.date).filter((d) => d <= today))
  if (days.size < MIN_DAYS) return null
  const rest = new Set((input.restDays ?? []).filter((d) => !days.has(d)))
  const sorted = [...days].sort()
  const first = sorted[0]

  // 記録した日を古い順に見て、間の日がすべてお休みなら同じ連続とみなす
  let run = 1
  let longest = 1
  let returns = 0
  let bridged = 0
  for (let i = 1; i < sorted.length; i++) {
    let d = addDays(sorted[i - 1], 1)
    const gap = d < sorted[i]
    while (d < sorted[i] && rest.has(d)) d = addDays(d, 1)
    if (d < sorted[i]) {
      returns++
      run = 0
    } else if (gap) bridged++
    run++
    longest = Math.max(longest, run)
  }

  // 今日まだ記録していない人の数字が、朝に1日減って見えないよう、昨日までで数える
  const end = days.has(today) ? today : addDays(today, -1)
  const count = (to: string, n: number) => Array.from({ length: n }, (_, i) => addDays(to, -i)).filter((d) => days.has(d)).length
  const age = daysBetween(first, end) + 1
  const of = Math.min(30, age)

  // 曜日ごとの抜け（お休みの日は抜けに数えない）。ほかの曜日の平均より2回以上多いときだけ（たまたまの偏りで言わないように）
  let weakDays: Continuity['weakDays'] = null
  if (age >= 28) {
    const missed = [0, 0, 0, 0, 0, 0, 0]
    for (let i = 0; i < 28; i++) {
      const d = addDays(end, -i)
      if (!days.has(d) && !rest.has(d)) missed[weekdayOf(d)]++
    }
    const most = Math.max(...missed)
    // 月曜から並べる（土日に抜ける人に「土曜日と日曜日」と言えるように）
    const weekdays = [1, 2, 3, 4, 5, 6, 0].filter((w) => missed[w] === most)
    const others = (missed.reduce((s, n) => s + n, 0) - most * weekdays.length) / (7 - weekdays.length)
    if (weekdays.length <= 2 && most - others >= 2) weakDays = { weekdays, missed: most }
  }

  const stateOf = (d: string): DayCell['state'] =>
    days.has(d) ? 'on' : rest.has(d) ? 'rest' : d > today ? 'future' : d < first ? 'before' : 'off'
  const linked = (d: string) => days.has(d) || rest.has(d)
  const start = addDays(today, -weekdayOf(today) - 7 * (WEEKS - 1))
  const weeks = Array.from({ length: WEEKS }, (_, w) =>
    Array.from({ length: 7 }, (_, i): DayCell => {
      const date = addDays(start, w * 7 + i)
      return {
        date,
        state: stateOf(date),
        left: linked(date) && linked(addDays(date, -1)),
        right: linked(date) && linked(addDays(date, 1)),
        today: date === today,
      }
    }),
  )

  return {
    total: days.size,
    recent: { days: count(end, of), of },
    previous: age >= 60 ? count(addDays(end, -30), 30) : null,
    current: streakStatus(input, today).days,
    longest,
    returns,
    bridged,
    weakDays,
    weeks,
  }
}
