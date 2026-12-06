import type { DailyActivity, ExerciseEntry, MealEntry, MealPreset, Profile, SavedProduct, WeightEntry } from './types'
import { today } from './storage'

export interface BackupData {
  app: 'diet-app'
  version: 1
  exportedAt: string
  profile: Profile | null
  weights: WeightEntry[]
  meals: MealEntry[]
  exercises: ExerciseEntry[]
  activity: Record<string, DailyActivity>
  presets?: MealPreset[]
  products?: Record<string, SavedProduct>
}

/** ファイルを共有シート (iOS) またはダウンロードで書き出す */
async function saveFile(name: string, content: string, type: string) {
  const file = new File([content], name, { type })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name })
      return
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function exportJson(data: Omit<BackupData, 'app' | 'version' | 'exportedAt'>) {
  const backup: BackupData = { app: 'diet-app', version: 1, exportedAt: new Date().toISOString(), ...data }
  return saveFile(`diet-backup-${today()}.json`, JSON.stringify(backup, null, 2), 'application/json')
}

const csvCell = (v: string | number) => {
  const s = String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function exportCsv(weights: WeightEntry[], meals: MealEntry[], exercises: ExerciseEntry[]) {
  const rows: (string | number)[][] = [['種類', '日付', '項目', '値', '単位']]
  for (const w of [...weights].sort((a, b) => a.date.localeCompare(b.date))) {
    rows.push(['体重', w.date, w.source === 'health' ? 'ヘルスケア' : '手入力', w.weightKg, 'kg'])
    if (w.bodyFatPct != null) rows.push(['体脂肪率', w.date, '', w.bodyFatPct, '%'])
    if (w.waistCm != null) rows.push(['ウエスト', w.date, '', w.waistCm, 'cm'])
  }
  for (const m of meals) rows.push(['食事', m.date, m.name, m.kcal, 'kcal'])
  for (const e of exercises) rows.push(['運動', e.date, `${e.name} (${e.minutes}分)`, e.kcal, 'kcal'])
  // Excelで文字化けしないようBOMを付ける
  const csv = '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n')
  return saveFile(`diet-records-${today()}.csv`, csv, 'text/csv')
}

export async function readBackup(file: File): Promise<BackupData> {
  const data = JSON.parse(await file.text())
  if (
    data?.app !== 'diet-app' ||
    !Array.isArray(data.weights) ||
    !Array.isArray(data.meals) ||
    !Array.isArray(data.exercises)
  ) {
    throw new Error('このアプリのバックアップファイルではありません')
  }
  return { ...data, activity: data.activity ?? {} }
}
