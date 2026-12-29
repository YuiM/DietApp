import type { DailyActivity, ExerciseEntry, MealEntry, MealPreset, MealType, Profile, QuickPrefs, SavedProduct, TargetAdjust, WeightEntry } from './types'
import { today } from './storage'
import { ADJUST_MAX, ADJUST_MIN } from './calc'
import { normalizeRestDays } from './review'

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
  quickPrefs?: QuickPrefs
  /** 連続記録のお休みの日（D-021） */
  restDays?: string[]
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

/** CSV の1セル。文字列が = + - @ などで始まる場合は表計算ソフトで数式として実行されないよう ' を付ける */
export const csvCell = (v: string | number) => {
  let s = String(v)
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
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

const MAX_BACKUP_BYTES = 20 * 1024 * 1024
const NOT_BACKUP = 'このアプリのバックアップファイルではありません'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown, max = 200): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined)
const numIn = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const oneOf = <T extends string>(v: unknown, values: readonly T[]): T | undefined =>
  values.includes(v as T) ? (v as T) : undefined
/** undefined の項目を取り除く（JSON にない項目を作らない） */
const compact = <T extends Obj>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T
const list = <T>(v: unknown, parse: (o: Obj) => T | null, max = 100000): T[] =>
  Array.isArray(v) ? v.slice(0, max).flatMap((o) => (isObj(o) ? (parse(o) ?? []) : [])) : []

function parseProfile(o: unknown): Profile | null {
  if (!isObj(o)) return null
  const p = {
    sex: oneOf(o.sex, ['male', 'female'] as const),
    age: numIn(o.age, 1, 130),
    heightCm: numIn(o.heightCm, 50, 300),
    targetWeightKg: numIn(o.targetWeightKg, 10, 500),
    activity: oneOf(o.activity, ['low', 'moderate', 'high'] as const),
    weeklyLossKg: numIn(o.weeklyLossKg, 0, 5),
  }
  if (!Object.values(p).every((v) => v !== undefined)) return null
  const targetAdjust = parseTargetAdjust(o.targetAdjust)
  return targetAdjust ? { ...(p as Profile), targetAdjust } : (p as Profile)
}

/** 目標を記録に合わせて直した分（D-029 段階2）。範囲の外・形の違うものは捨てて、設定からの計算に戻す */
function parseTargetAdjust(o: unknown): TargetAdjust | undefined {
  if (!isObj(o) || !isDate(o.date) || typeof o.activeEnergy !== 'boolean') return undefined
  const kcal = numIn(o.kcal, ADJUST_MIN, ADJUST_MAX)
  // 0 は「減らした分を戻した」。次の提案を待つ日付として残す
  return kcal !== undefined ? { kcal, date: o.date, activeEnergy: o.activeEnergy } : undefined
}

function parseWeight(o: Obj): WeightEntry | null {
  const id = str(o.id, 100)
  const weightKg = numIn(o.weightKg, 10, 500)
  if (!id || !isDate(o.date) || weightKg === undefined) return null
  return compact({
    id,
    date: o.date,
    weightKg,
    source: oneOf(o.source, ['manual', 'health'] as const),
    bodyFatPct: numIn(o.bodyFatPct, 1, 80),
    waistCm: numIn(o.waistCm, 20, 300),
  })
}

function parseMeal(o: Obj): MealEntry | null {
  const id = str(o.id, 100)
  const type = oneOf(o.type, ['breakfast', 'lunch', 'dinner', 'snack'] as const)
  const name = str(o.name)
  const kcal = numIn(o.kcal, 0, 20000)
  if (!id || !isDate(o.date) || !type || name === undefined || kcal === undefined) return null
  return { id, date: o.date, type, name, kcal }
}

function parseExercise(o: Obj): ExerciseEntry | null {
  const id = str(o.id, 100)
  const name = str(o.name)
  const minutes = numIn(o.minutes, 0, 1440)
  const kcal = numIn(o.kcal, 0, 20000)
  if (!id || !isDate(o.date) || name === undefined || minutes === undefined || kcal === undefined) return null
  return { id, date: o.date, name, minutes, kcal }
}

function parseActivity(v: unknown): Record<string, DailyActivity> {
  const out: Record<string, DailyActivity> = {}
  if (!isObj(v)) return out
  for (const [key, o] of Object.entries(v)) {
    if (!isDate(key) || !isObj(o)) continue
    out[key] = compact({
      date: key,
      steps: numIn(o.steps, 0, 200000),
      activeKcal: numIn(o.activeKcal, 0, 20000),
      sleepMin: numIn(o.sleepMin, 0, 1440),
    })
  }
  return out
}

function parsePreset(o: Obj): MealPreset | null {
  const id = str(o.id, 100)
  const name = str(o.name)
  if (!id || name === undefined) return null
  const items = list(o.items, (i) => {
    const n = str(i.name)
    const kcal = numIn(i.kcal, 0, 20000)
    return n === undefined || kcal === undefined ? null : { name: n, kcal }
  }, 100)
  return { id, name, items }
}

function parseProducts(v: unknown): Record<string, SavedProduct> | undefined {
  if (!isObj(v)) return undefined
  const out: Record<string, SavedProduct> = {}
  for (const [code, o] of Object.entries(v)) {
    if (!/^\d{8,14}$/.test(code) || !isObj(o)) continue
    const name = str(o.name)
    const kcal = numIn(o.kcal, 0, 20000)
    if (name === undefined || kcal === undefined) continue
    out[code] = compact({
      code,
      name,
      kcal,
      servingKcal: numIn(o.servingKcal, 0, 20000),
      servingLabel: str(o.servingLabel, 100),
      kcal100g: numIn(o.kcal100g, 0, 2000),
      packageG: numIn(o.packageG, 0, 100000),
      updatedAt: str(o.updatedAt, 40) ?? '',
    })
  }
  return out
}

const MEAL_TYPES = ['breakfast', 'lunch', 'dinner', 'snack'] as const

/** ワンタップ記録の候補の好み（ピン留め・外した候補）。区分ごとに件数を絞る */
function parseQuickPrefs(v: unknown): QuickPrefs | undefined {
  if (!isObj(v)) return undefined
  const pinned: QuickPrefs['pinned'] = {}
  const hidden: QuickPrefs['hidden'] = {}
  const pinnedIn = isObj(v.pinned) ? v.pinned : {}
  const hiddenIn = isObj(v.hidden) ? v.hidden : {}
  for (const t of MEAL_TYPES as readonly MealType[]) {
    const pins = list(pinnedIn[t], (i) => {
      const name = str(i.name)
      const kcal = numIn(i.kcal, 0, 20000)
      return name === undefined || kcal === undefined ? null : { name, kcal }
    }, 4)
    if (pins.length) pinned[t] = pins
    const names = Array.isArray(hiddenIn[t]) ? (hiddenIn[t] as unknown[]).slice(0, 1000).flatMap((n) => str(n) ?? []) : []
    if (names.length) hidden[t] = names
  }
  return { pinned, hidden }
}

/**
 * バックアップを読み込む。ファイルの中身は信用せず、型と範囲を確かめた項目だけを取り出す
 * （壊れたデータで画面が落ちたり、想定外の項目が保存されたりしないように）
 */
export async function readBackup(file: File): Promise<BackupData> {
  if (file.size > MAX_BACKUP_BYTES) throw new Error('ファイルが大きすぎます')
  let data: unknown
  try {
    data = JSON.parse(await file.text())
  } catch {
    throw new Error(NOT_BACKUP)
  }
  if (
    !isObj(data) ||
    data.app !== 'diet-app' ||
    !Array.isArray(data.weights) ||
    !Array.isArray(data.meals) ||
    !Array.isArray(data.exercises)
  ) {
    throw new Error(NOT_BACKUP)
  }
  return compact({
    app: 'diet-app' as const,
    version: 1 as const,
    exportedAt: str(data.exportedAt, 40) ?? '',
    profile: parseProfile(data.profile),
    weights: list(data.weights, parseWeight),
    meals: list(data.meals, parseMeal),
    exercises: list(data.exercises, parseExercise),
    activity: parseActivity(data.activity),
    presets: Array.isArray(data.presets) ? list(data.presets, parsePreset, 1000) : undefined,
    products: parseProducts(data.products),
    quickPrefs: parseQuickPrefs(data.quickPrefs),
    restDays: Array.isArray(data.restDays) ? normalizeRestDays(data.restDays.slice(0, 1000).filter(isDate)) : undefined,
  })
}
