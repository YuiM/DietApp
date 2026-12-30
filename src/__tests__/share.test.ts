import { describe, expect, it, vi } from 'vitest'
import { shareToLine, todayText, weekText, type TodaySummary } from '../share'
import type { Review } from '../review'

const day: TodaySummary = { date: '2026-12-06', weightKg: 71.5, toGoKg: 6.5, target: 1500, eaten: 650, burned: 132, sleepMin: 410, steps: 8200, streak: 3 }

describe('体重を保つ設定の共有（D-041）', () => {
  it('目標の近くにいるときは「キープ中」、体重を載せないときは出さない', () => {
    const s = { date: '2026-12-30', weightKg: 68.4, toGoKg: 0.4, keeping: true, target: 2378, eaten: 0, burned: 0, streak: 0 }
    expect(todayText(s, true)).toContain('体重 68.4 kg（目標体重をキープ中）')
    expect(todayText({ ...s, keeping: false }, true)).toContain('目標まで 0.4 kg')
    expect(todayText(s, false)).not.toContain('キープ中')
  })
})

describe('LINE 共有の文面', () => {
  it('体重は選んだときだけ含める', () => {
    expect(todayText(day, false)).not.toContain('71.5')
    expect(todayText(day, true)).toContain('⚖️ 体重 71.5 kg（目標まで 6.5 kg）')
  })

  it('残り・オーバー・連続記録', () => {
    const t = todayText(day, false)
    expect(t.split('\n')[0]).toBe('📊 12/6 のダイエット記録')
    expect(t).toContain('✅ 残り 982 kcal')
    expect(t).toContain('🔥 3日連続で記録中（🔥 3日連続）')
    expect(todayText({ ...day, eaten: 2000 }, false)).toContain('⚠️ 368 kcal オーバー')
  })

  it('値のない行は出さない', () => {
    const t = todayText({ ...day, burned: 0, sleepMin: undefined, steps: undefined, streak: 0 }, false)
    expect(t).not.toMatch(/運動|睡眠|歩数|連続/)
  })

  it('週の文面', () => {
    const w = { recordedDays: 4, mealDays: 3, avgIntake: 700, withinTargetDays: 3, burned: 132, avgWeight: 72, avgSleepMin: 410, topFoods: [] }
    const r: Review = { streak: 0, thisWeek: w, lastWeek: { ...w, avgWeight: 72.4, avgIntake: 700 }, next: null, prev: null }
    expect(weekText(r, true)).toContain('⚖️ 平均体重 72.0 kg（先週比 -0.4kg）')
    expect(weekText(r, true)).toContain('🍚 平均摂取 700 kcal（先週と同じ）')
    expect(weekText(r, false)).not.toContain('体重')
    expect(weekText(r, true)).not.toContain('先週決めた')
  })

  it('先週の一手ができた週だけ、結果を文面に入れる（D-017）', () => {
    const w = { recordedDays: 7, mealDays: 7, avgIntake: 1300, withinTargetDays: 7, burned: 0, avgWeight: null, avgSleepMin: null, topFoods: [] }
    const step = { kind: 'meal-up' as const, title: '来週は夕食を1日 300 kcal 軽めに', reason: '' }
    const done: Review = { streak: 0, thisWeek: w, lastWeek: w, next: null, prev: { step, done: true, result: '夕食 1日 900 → 650 kcal（-250 kcal）' } }
    expect(weekText(done, false)).toContain('🎯 先週決めたことができました：夕食 1日 900 → 650 kcal（-250 kcal）')
    expect(weekText({ ...done, prev: { ...done.prev!, done: false } }, false)).not.toContain('先週決めた')
  })

  it('LINE の共有 URL を文面ごとエンコードして開く', () => {
    const open = vi.fn()
    vi.stubGlobal('window', { open })
    shareToLine('a&b=c\n改行')
    vi.unstubAllGlobals()
    expect(open).toHaveBeenCalledWith(`https://line.me/R/share?text=${encodeURIComponent('a&b=c\n改行')}`, '_blank', 'noopener')
  })
})
