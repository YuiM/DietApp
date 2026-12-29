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

  it('記録に合わせて直した目標（D-029 段階2）は、減らすほうだけ基礎代謝・下限・標準体重で止める', () => {
    const p: Profile = { ...male, activity: 'moderate' } // 172cm・標準体重 65.1kg
    const t = (kcal: number, kg = 80, over: Partial<Profile> = {}) =>
      targetCalories({ ...p, ...over, targetAdjust: { kcal, date: '2026-12-01', activeEnergy: false } }, kg)
    const base = targetCalories(p, 80)
    expect(t(150)).toBe(base + 150)
    expect(t(-100)).toBe(base - 100)
    // 保存された値が範囲の外でも、決めた範囲までしか動かさない
    expect(t(5000)).toBe(base + 400)
    expect(t(-5000)).toBe(base - 200)
    expect(t(NaN)).toBe(base)
    // 標準体重より軽くなったら減らさない。増やすほうは残す
    expect(t(-100, 64)).toBe(targetCalories(p, 64))
    expect(t(100, 64)).toBe(targetCalories(p, 64) + 100)
    // 基礎代謝より下げない。もとの目標が基礎代謝より低いときも、もとの目標より上げない
    expect(t(-200, 80, { weeklyLossKg: 0.75 })).toBe(Math.ceil(bmr(p, 80)))
    expect(t(-200, 80, { activity: 'low' })).toBe(targetCalories({ ...p, activity: 'low' }, 80))
    // 18歳未満には使わない
    expect(t(-100, 80, { age: 17 })).toBe(targetCalories({ ...p, age: 17 }, 80))
    expect(t(100, 80, { age: 17 })).toBe(targetCalories({ ...p, age: 17 }, 80))
  })

  it('標準体重と運動の消費カロリー', () => {
    expect(idealWeight(172)).toBeCloseTo(65.08, 2)
    expect(exerciseKcal(3.5, 72, 30)).toBe(132)
    expect(exerciseKcal(3.5, 72, 0)).toBe(0)
  })
})
