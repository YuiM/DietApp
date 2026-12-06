export type Sex = 'male' | 'female'
export type Activity = 'low' | 'moderate' | 'high'

export interface Profile {
  sex: Sex
  age: number
  heightCm: number
  targetWeightKg: number
  activity: Activity
  /** 1週間あたりの減量目標 (kg) */
  weeklyLossKg: number
}

export interface WeightEntry {
  id: string
  date: string // YYYY-MM-DD
  weightKg: number
  /** 未指定は手入力 */
  source?: 'manual' | 'health'
}

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack'

export interface MealEntry {
  id: string
  date: string
  type: MealType
  name: string
  kcal: number
}

export interface ExerciseEntry {
  id: string
  date: string
  name: string
  minutes: number
  kcal: number
}

/** ヘルスケアから取り込んだ1日の活動量 */
export interface DailyActivity {
  date: string
  steps?: number
  activeKcal?: number
}

export interface HealthSettings {
  enabled: boolean
  /** その日の消費カロリーにヘルスケアのアクティブエネルギーを使う */
  useActiveEnergy: boolean
  lastSync?: string // ISO日時
}

/** ワンタップで記録できる食事セット (お気に入り) */
export interface MealPreset {
  id: string
  name: string
  items: { name: string; kcal: number }[]
}

export interface ReminderItem {
  enabled: boolean
  time: string // HH:MM
}

export interface ReminderSettings {
  weight: ReminderItem
  meal: ReminderItem
}
