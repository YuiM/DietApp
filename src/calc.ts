import type { Activity, Profile } from './types'

export function bmi(weightKg: number, heightCm: number): number {
  const h = heightCm / 100
  return weightKg / (h * h)
}

export function bmiLabel(v: number): string {
  if (v < 18.5) return '低体重'
  if (v < 25) return '普通体重'
  if (v < 30) return '肥満 (1度)'
  if (v < 35) return '肥満 (2度)'
  if (v < 40) return '肥満 (3度)'
  return '肥満 (4度)'
}

/** Mifflin-St Jeor式による基礎代謝 (kcal/日) */
export function bmr(p: Profile, weightKg: number): number {
  const base = 10 * weightKg + 6.25 * p.heightCm - 5 * p.age
  return p.sex === 'male' ? base + 5 : base - 161
}

const activityFactor: Record<Activity, number> = {
  low: 1.2,
  moderate: 1.55,
  high: 1.725,
}

export const activityLabel: Record<Activity, string> = {
  low: '低い (デスクワーク中心)',
  moderate: '普通 (週3〜5回運動)',
  high: '高い (毎日運動・肉体労働)',
}

export function tdee(p: Profile, weightKg: number): number {
  return bmr(p, weightKg) * activityFactor[p.activity]
}

/** これより下の目標は出さない摂取カロリー (kcal/日) */
export const intakeFloor = (p: Profile) => (p.sex === 'male' ? 1500 : 1200)

/** 脂肪1kg ≈ 7,200kcal として1日の目標摂取カロリーを計算 */
export function targetCalories(p: Profile, weightKg: number): number {
  const deficit = (p.weeklyLossKg * 7200) / 7
  return Math.max(intakeFloor(p), Math.round(tdee(p, weightKg) - deficit))
}

/** 標準体重 (BMI 22) */
export function idealWeight(heightCm: number): number {
  const h = heightCm / 100
  return 22 * h * h
}

export interface ExercisePreset {
  name: string
  met: number
}

export const exercisePresets: ExercisePreset[] = [
  { name: 'ウォーキング', met: 3.5 },
  { name: '早歩き', met: 4.3 },
  { name: 'ジョギング', met: 7.0 },
  { name: 'ランニング', met: 9.8 },
  { name: 'サイクリング', met: 6.8 },
  { name: '水泳', met: 6.0 },
  { name: '筋トレ', met: 5.0 },
  { name: 'ヨガ', met: 2.5 },
  { name: 'ストレッチ', met: 2.3 },
]

/** METs × 体重(kg) × 時間(h) × 1.05 */
export function exerciseKcal(met: number, weightKg: number, minutes: number) {
  return Math.round(met * weightKg * (minutes / 60) * 1.05)
}
