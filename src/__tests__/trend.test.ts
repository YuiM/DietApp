import { describe, expect, it } from 'vitest'
import { forecast, weightTrend } from '../trend'
import type { WeightEntry } from '../types'
import { addDays } from '../storage'

const series = (start: string, kgs: number[], step = 1): WeightEntry[] =>
  kgs.map((kg, i) => ({ id: String(i), date: addDays(start, i * step), weightKg: kg }))

describe('trend', () => {
  it('最初の点はそのまま、以降はならされる', () => {
    const t = weightTrend(series('2026-11-01', [70, 72]))
    expect(t[0].trend).toBe(70)
    expect(t[1].trend).toBeCloseTo(70.2, 5)
  })

  it('記録が4件未満なら予測しない', () => {
    expect(forecast(series('2026-11-01', [72, 71.8, 71.6]), 65)).toBeNull()
  })

  it('減っていれば目標到達日を予測する', () => {
    const kgs = Array.from({ length: 21 }, (_, i) => 75 - i * 0.1)
    const f = forecast(series('2026-11-01', kgs), 70)!
    expect(f.weeklyChange).toBeLessThan(0)
    expect(f.reached).toBe(false)
    expect(f.goalDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(f.goalDate! > '2026-11-21').toBe(true)
  })

  it('増えている・横ばいなら到達日は出さない', () => {
    const kgs = Array.from({ length: 14 }, (_, i) => 70 + i * 0.05)
    expect(forecast(series('2026-11-01', kgs), 65)!.goalDate).toBeNull()
  })

  it('すでに目標以下なら達成扱い', () => {
    const f = forecast(series('2026-11-01', [64, 64, 64, 64, 64, 64, 64, 64]), 65)!
    expect(f.reached).toBe(true)
  })
})
