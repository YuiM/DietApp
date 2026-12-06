import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { streakBadge, weeklyReview } from '../review'
import type { MealEntry, WeightEntry } from '../types'

const base = { exercises: [], activity: {}, useActiveEnergy: true, target: 1500 }

describe('weeklyReview', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 6, 12))
  })
  afterEach(() => vi.useRealTimers())

  it('連続記録日数: 今日の記録がなくても昨日から数える', () => {
    const weights: WeightEntry[] = ['2026-12-05', '2026-12-04', '2026-12-02'].map((date, i) => ({ id: String(i), date, weightKg: 70 }))
    expect(weeklyReview({ ...base, weights, meals: [] }).streak).toBe(2)
  })

  it('記録がなければ0日', () => {
    expect(weeklyReview({ ...base, weights: [], meals: [] }).streak).toBe(0)
  })

  it('平均と目標内の日数、よく食べたもの', () => {
    const meals: MealEntry[] = [
      { id: '1', date: '2026-12-06', type: 'lunch', name: '鮭定食', kcal: 1000 },
      { id: '2', date: '2026-12-06', type: 'dinner', name: 'カレー', kcal: 800 },
      { id: '3', date: '2026-12-05', type: 'lunch', name: '鮭定食', kcal: 600 },
      { id: '4', date: '2026-11-25', type: 'lunch', name: '先週', kcal: 2000 },
    ]
    const r = weeklyReview({ ...base, weights: [], meals })
    expect(r.thisWeek.avgIntake).toBe(1200)
    expect(r.thisWeek.mealDays).toBe(2)
    expect(r.thisWeek.withinTargetDays).toBe(1)
    expect(r.thisWeek.topFoods[0]).toEqual({ name: '鮭定食', count: 2 })
    expect(r.lastWeek.avgIntake).toBe(2000)
  })

  it('ヘルスケアの活動量を優先して消費に数える', () => {
    const r = weeklyReview({
      ...base,
      weights: [],
      meals: [],
      exercises: [{ id: 'e', date: '2026-12-06', name: 'ウォーキング', minutes: 30, kcal: 132 }],
      activity: { '2026-12-06': { date: '2026-12-06', activeKcal: 400, sleepMin: 420 }, '2026-12-05': { date: '2026-12-05', sleepMin: 360 } },
    })
    expect(r.thisWeek.burned).toBe(400)
    expect(r.thisWeek.avgSleepMin).toBe(390)
  })

  it('バッジ', () => {
    expect(streakBadge(2)).toBeNull()
    expect(streakBadge(3)).toBe('🔥 3日連続')
    expect(streakBadge(100)).toBe('🏆 100日連続')
  })
})
