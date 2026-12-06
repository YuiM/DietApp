import { Capacitor, registerPlugin } from '@capacitor/core'
import type { DailyActivity, WeightEntry } from './types'
import { newId, today } from './storage'

interface WeightSample {
  date: string
  timestamp: number
  kg: number
  source: string
}

interface BodyFatSample {
  date: string
  timestamp: number
  pct: number
}

interface HealthKitPlugin {
  isAvailable(): Promise<{ available: boolean }>
  requestAuthorization(): Promise<{ completed: boolean }>
  readWeights(opts: { startDate: string; endDate: string }): Promise<{ samples: WeightSample[] }>
  readDailyActivity(opts: { startDate: string; endDate: string }): Promise<{ days: DailyActivity[] }>
  readBodyFat(opts: { startDate: string; endDate: string }): Promise<{ samples: BodyFatSample[] }>
  readSleep(opts: { startDate: string; endDate: string }): Promise<{ days: { date: string; sleepMin: number }[] }>
  saveWeight(opts: { date: string; kg: number }): Promise<{ saved: boolean }>
}

/** 2: 体脂肪率・睡眠の読み取りと体重の書き込みを追加 */
export const HEALTH_AUTH_VERSION = 2

const HealthKit = registerPlugin<HealthKitPlugin>('HealthKit')

/** iOSアプリとして動いているときだけヘルスケアを使える */
export const isHealthPlatform = () => Capacitor.getPlatform() === 'ios'

export async function healthAvailable(): Promise<boolean> {
  if (!isHealthPlatform()) return false
  try {
    return (await HealthKit.isAvailable()).available
  } catch {
    return false
  }
}

export async function requestHealthAccess(): Promise<void> {
  await HealthKit.requestAuthorization()
}

/** アプリで記録した体重をヘルスケアに書き込む */
export async function saveWeightToHealth(date: string, kg: number): Promise<void> {
  await HealthKit.saveWeight({ date, kg })
}

/** 日付ごとに最後の測定値を採用 */
function latestPerDay<T extends { date: string; timestamp: number }>(samples: T[]): Map<string, T> {
  const map = new Map<string, T>()
  for (const s of samples) {
    const prev = map.get(s.date)
    if (!prev || s.timestamp >= prev.timestamp) map.set(s.date, s)
  }
  return map
}

function daysAgo(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export interface SyncResult {
  weights: WeightEntry[]
  activity: Record<string, DailyActivity>
  importedWeights: number
}

/**
 * ヘルスケアから体重と活動量を取り込み、既存データとマージする。
 * - 体重は1日1件 (その日の最後の測定値)。手入力の記録がある日は手入力を優先する。
 * - 初回は過去1年分、2回目以降は前回同期の3日前から取り込む。
 */
export async function syncHealth(
  weights: WeightEntry[],
  activity: Record<string, DailyActivity>,
  lastSync?: string,
): Promise<SyncResult> {
  let startDate = daysAgo(365)
  if (lastSync) {
    const d = new Date(lastSync)
    d.setDate(d.getDate() - 3)
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    if (iso > startDate) startDate = iso
  }
  const range = { startDate, endDate: today() }
  const [{ samples }, { days }, fat, sleep] = await Promise.all([
    HealthKit.readWeights(range),
    HealthKit.readDailyActivity(range),
    HealthKit.readBodyFat(range).catch(() => ({ samples: [] as BodyFatSample[] })),
    HealthKit.readSleep(range).catch(() => ({ days: [] })),
  ])

  const latestByDay = latestPerDay<WeightSample>(samples)

  const byDate = new Map(weights.map((w) => [w.date, w]))
  let importedWeights = 0
  for (const [date, s] of latestByDay) {
    const existing = byDate.get(date)
    if (existing && existing.source !== 'health') continue // 手入力を優先
    const kg = Math.round(s.kg * 10) / 10
    if (existing?.weightKg === kg) continue
    byDate.set(date, { ...existing, id: existing?.id ?? newId(), date, weightKg: kg, source: 'health' })
    importedWeights++
  }

  // 体脂肪率は、その日の体重記録に未入力なら補う
  for (const [date, f] of latestPerDay(fat.samples)) {
    const existing = byDate.get(date)
    if (!existing || (existing.bodyFatPct != null && existing.source !== 'health')) continue
    byDate.set(date, { ...existing, bodyFatPct: Math.round(f.pct * 10) / 10 })
  }

  const nextActivity = { ...activity }
  for (const d of days) nextActivity[d.date] = { ...nextActivity[d.date], ...d }
  for (const d of sleep.days) nextActivity[d.date] = { ...nextActivity[d.date], date: d.date, sleepMin: d.sleepMin }

  return { weights: [...byDate.values()], activity: nextActivity, importedWeights }
}
