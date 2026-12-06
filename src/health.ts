import { Capacitor, registerPlugin } from '@capacitor/core'
import type { DailyActivity, WeightEntry } from './types'
import { newId, today } from './storage'

interface WeightSample {
  date: string
  timestamp: number
  kg: number
  source: string
}

interface HealthKitPlugin {
  isAvailable(): Promise<{ available: boolean }>
  requestAuthorization(): Promise<{ completed: boolean }>
  readWeights(opts: { startDate: string; endDate: string }): Promise<{ samples: WeightSample[] }>
  readDailyActivity(opts: { startDate: string; endDate: string }): Promise<{ days: DailyActivity[] }>
}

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
  const [{ samples }, { days }] = await Promise.all([
    HealthKit.readWeights(range),
    HealthKit.readDailyActivity(range),
  ])

  // 日付ごとに最後の測定値を採用
  const latestByDay = new Map<string, WeightSample>()
  for (const s of samples) {
    const prev = latestByDay.get(s.date)
    if (!prev || s.timestamp >= prev.timestamp) latestByDay.set(s.date, s)
  }

  const byDate = new Map(weights.map((w) => [w.date, w]))
  let importedWeights = 0
  for (const [date, s] of latestByDay) {
    const existing = byDate.get(date)
    if (existing && existing.source !== 'health') continue // 手入力を優先
    const kg = Math.round(s.kg * 10) / 10
    if (existing?.weightKg === kg) continue
    byDate.set(date, { id: existing?.id ?? newId(), date, weightKg: kg, source: 'health' })
    importedWeights++
  }

  const nextActivity = { ...activity }
  for (const d of days) nextActivity[d.date] = d

  return { weights: [...byDate.values()], activity: nextActivity, importedWeights }
}
