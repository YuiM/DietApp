import { describe, expect, it } from 'vitest'
import { bmi, bmiLabel, bmr, exerciseKcal, idealWeight, targetCalories } from '../calc'
import type { Profile } from '../types'

const male: Profile = { sex: 'male', age: 35, heightCm: 172, targetWeightKg: 65, activity: 'low', weeklyLossKg: 0.5 }

describe('calc', () => {
  it('BMI と判定', () => {
    expect(bmi(72, 172)).toBeCloseTo(24.34, 2)
    expect(bmiLabel(18.4)).toBe('低体重')
    expect(bmiLabel(18.5)).toBe('普通体重')
    expect(bmiLabel(25)).toBe('肥満 (1度)')
    expect(bmiLabel(40)).toBe('肥満 (4度)')
  })

  it('基礎代謝 (Mifflin-St Jeor)', () => {
    expect(bmr(male, 72)).toBeCloseTo(10 * 72 + 6.25 * 172 - 5 * 35 + 5)
    expect(bmr({ ...male, sex: 'female' }, 72)).toBeCloseTo(10 * 72 + 6.25 * 172 - 5 * 35 - 161)
  })

  it('目標摂取カロリーは下限を割らない', () => {
    expect(targetCalories(male, 72)).toBe(1500)
    expect(targetCalories({ ...male, weeklyLossKg: 0, activity: 'high' }, 90)).toBeGreaterThan(2500)
    expect(targetCalories({ ...male, sex: 'female', weeklyLossKg: 1 }, 50)).toBe(1200)
  })

  it('標準体重と運動の消費カロリー', () => {
    expect(idealWeight(172)).toBeCloseTo(65.08, 2)
    expect(exerciseKcal(3.5, 72, 30)).toBe(132)
    expect(exerciseKcal(3.5, 72, 0)).toBe(0)
  })
})
