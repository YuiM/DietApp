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
