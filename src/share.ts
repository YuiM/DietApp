import type { Review, WeekStats } from './review'
import { streakBadge } from './review'
import { formatMinutes } from './storage'
import { Capacitor } from '@capacitor/core'

export interface TodaySummary {
  date: string
  weightKg: number
  toGoKg: number
  /** 体重を保つ設定で、目標体重の近くにいる（D-041） */
  keeping?: boolean
  target: number
  eaten: number
  burned: number
  sleepMin?: number
  steps?: number
  streak: number
}

const md = (iso: string) => {
  const [, m, d] = iso.split('-')
  return `${Number(m)}/${Number(d)}`
}

const kcal = (n: number) => `${n.toLocaleString()} kcal`

function streakLine(streak: number) {
  if (streak <= 0) return null
  const badge = streakBadge(streak)
  return `🔥 ${streak}日連続で記録中${badge ? `（${badge}）` : ''}`
}

export function todayText(s: TodaySummary, includeWeight: boolean): string {
  const remaining = s.target + s.burned - s.eaten
  const lines = [
    `📊 ${md(s.date)} のダイエット記録`,
    includeWeight && `⚖️ 体重 ${s.weightKg.toFixed(1)} kg（${s.keeping ? '目標体重をキープ中' : s.toGoKg > 0 ? `目標まで ${s.toGoKg.toFixed(1)} kg` : '目標達成 🎉'}）`,
    `🍚 摂取 ${kcal(s.eaten)} / 目標 ${kcal(s.target)}`,
    s.burned > 0 && `🏃 運動・活動 +${kcal(s.burned)}`,
    remaining >= 0 ? `✅ 残り ${kcal(remaining)}` : `⚠️ ${kcal(-remaining)} オーバー`,
    s.steps != null && `👟 歩数 ${s.steps.toLocaleString()} 歩`,
    s.sleepMin != null && `😴 睡眠 ${formatMinutes(s.sleepMin)}`,
    streakLine(s.streak),
  ]
  return lines.filter(Boolean).join('\n')
}

function delta(now: number | null, prev: number | null, digits: number, unit: string) {
  if (now == null || prev == null) return ''
  const d = now - prev
  if (Math.abs(d) < 0.5 * 10 ** -digits) return '（先週と同じ）'
  return `（先週比 ${d > 0 ? '+' : ''}${d.toFixed(digits)}${unit}）`
}

export function weekText(r: Review, includeWeight: boolean): string {
  const w: WeekStats = r.thisWeek
  const l: WeekStats = r.lastWeek
  const lines = [
    '📅 この1週間のふりかえり',
    `📝 記録した日 ${w.recordedDays} / 7 日`,
    includeWeight && w.avgWeight != null && `⚖️ 平均体重 ${w.avgWeight.toFixed(1)} kg${delta(w.avgWeight, l.avgWeight, 1, 'kg')}`,
    w.avgIntake != null && `🍚 平均摂取 ${kcal(w.avgIntake)}${delta(w.avgIntake, l.avgIntake, 0, 'kcal')}`,
    w.mealDays > 0 && `✅ 目標内の日 ${w.withinTargetDays} / ${w.mealDays} 日`,
    w.burned > 0 && `🏃 運動・活動 ${kcal(w.burned)}`,
    w.avgSleepMin != null && `😴 平均睡眠 ${formatMinutes(w.avgSleepMin)}`,
    streakLine(r.streak),
    // 先週決めた一手ができたときだけ載せる（できなかった週は共有しない。D-017）
    r.prev?.done && `🎯 先週決めたことができました：${r.prev.result}`,
  ]
  return lines.filter(Boolean).join('\n')
}

/** LINE の共有画面を開く（アプリが入っていれば LINE アプリ、なければ Web 版） */
export function shareToLine(text: string) {
  const url = `https://line.me/R/share?text=${encodeURIComponent(text)}`
  if (Capacitor.isNativePlatform()) {
    // アプリ内では外部ドメインへの遷移を Capacitor が LINE アプリ（なければ Safari）に渡す
    window.location.href = url
  } else {
    window.open(url, '_blank', 'noopener')
  }
}
