import { describe, expect, it } from 'vitest'
import { continuity } from '../continuity'
import { streakStatus } from '../review'
import { addDays } from '../storage'
import type { MealEntry } from '../types'

const meals = (dates: string[]): MealEntry[] => dates.map((date, i) => ({ id: String(i), date, type: 'lunch', name: '定食', kcal: 700 }))
const input = (dates: string[], restDays: string[] = []) => ({ weights: [], exercises: [], meals: meals(dates), restDays })
/** end までの n 日（skip は、end から何日前を抜くか） */
const range = (end: string, n: number, skip: number[] = []) =>
  Array.from({ length: n }, (_, i) => i).filter((i) => !skip.includes(i)).map((i) => addDays(end, -i))

describe('続き具合（D-024）', () => {
  it('3日記録するまでは出さない。今日より先の日付は数えない', () => {
    expect(continuity(input([]), '2027-01-01')).toBeNull()
    expect(continuity(input(['2026-12-31', '2027-01-01', '2027-01-02']), '2027-01-01')).toBeNull()
    expect(continuity(input(range('2027-01-01', 3)), '2027-01-01')).toMatchObject({ total: 3, recent: { days: 3, of: 3 }, previous: null, current: 3, longest: 3, returns: 0 })
  })

  it('年をまたいでも連続のままで、帯もつながる', () => {
    const c = continuity(input(range('2027-01-01', 10)), '2027-01-01')!
    expect(c).toMatchObject({ current: 10, longest: 10, returns: 0, recent: { days: 10, of: 10 } })
    expect(c.weeks.map((w) => w[0].date)).toEqual(['2026-11-29', '2026-12-06', '2026-12-13', '2026-12-20', '2026-12-27'])
    const cell = (d: string) => c.weeks.flat().find((x) => x.date === d)!
    expect(cell('2026-12-31')).toMatchObject({ state: 'on', left: true, right: true, today: false })
    expect(cell('2027-01-01')).toMatchObject({ state: 'on', left: true, right: false, today: true })
    expect(cell('2027-01-02').state).toBe('future')
    expect(cell('2026-12-22').state).toBe('before')
  })

  it('今日まだ記録していなくても、昨日までの数は減らない', () => {
    expect(continuity(input(range('2026-12-31', 30)), '2027-01-01')).toMatchObject({ recent: { days: 30, of: 30 }, current: 30 })
  })

  it('お休みの日は連続をつなぐが、日数には数えない。抜けた日は「また始めた」に数える', () => {
    // 1/1〜12/30、（12/29 お休み）、12/28〜12/26、（12/25・24 抜け）、12/23〜12/22
    const dates = range('2027-01-01', 11, [3, 7, 8])
    expect(continuity(input(dates, ['2026-12-29']), '2027-01-01')).toMatchObject({ total: 8, current: 6, longest: 6, returns: 1, bridged: 1, recent: { days: 8, of: 11 } })
    expect(continuity(input(dates), '2027-01-01')).toMatchObject({ current: 3, longest: 3, returns: 2, bridged: 0 })
  })

  it('その前の30日は、はじめてから60日たった人にだけ出す', () => {
    expect(continuity(input(range('2027-01-01', 59)), '2027-01-01')!.previous).toBeNull()
    expect(continuity(input(range('2027-01-01', 60, [40, 41])), '2027-01-01')!.previous).toBe(28)
  })

  it('何日も空いた人は 0日になり、いまの連続も 0', () => {
    expect(continuity(input(range('2026-10-10', 20)), '2027-01-01')).toMatchObject({ total: 20, recent: { days: 0, of: 30 }, previous: 0, current: 0, longest: 20, returns: 0 })
  })

  it('はっきり抜けている曜日だけを言う。お休みの日は抜けに数えない', () => {
    // 2027-01-01 は金曜。6・13・20・27日前は土曜
    expect(continuity(input(range('2027-01-01', 40, [6, 13, 20])), '2027-01-01')!.weakDays).toEqual({ weekdays: [6], missed: 3 })
    const rest = [addDays('2027-01-01', -6), addDays('2027-01-01', -20)]
    expect(continuity(input(range('2027-01-01', 40, [6, 13, 20]), rest), '2027-01-01')!.weakDays).toBeNull()
    // 土日だけ毎週抜ける人には、2つとも言う（確認役の指摘4）。3つ以上の曜日が並ぶときは言わない
    const weekend = [5, 6, 12, 13, 19, 20, 26, 27]
    expect(continuity(input(range('2027-01-01', 40, weekend)), '2027-01-01')!.weakDays).toEqual({ weekdays: [6, 0], missed: 4 })
    expect(continuity(input(range('2027-01-01', 40, [...weekend, 4, 11, 18, 25])), '2027-01-01')!.weakDays).toBeNull()
    // ばらばらに抜けた人、始めて4週間たたない人には言わない
    expect(continuity(input(range('2027-01-01', 40, [0, 2, 4, 6, 8, 10, 12, 13, 15, 17, 19])), '2027-01-01')!.weakDays).toBeNull()
    expect(continuity(input(range('2027-01-01', 20, [6, 13])), '2027-01-01')!.weakDays).toBeNull()
  })

  it('いまの連続は、どの記録のしかたでもホームの連続記録と同じで、最長を超えない', () => {
    let seed = 7
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let t = 0; t < 300; t++) {
      const dates = Array.from({ length: 50 }, (_, i) => i).filter(() => rand() < 0.75).map((i) => addDays('2027-01-10', -i))
      const rest = Array.from({ length: 7 }, (_, i) => addDays('2027-01-11', -i * 7 - (t % 7)))
      const c = continuity(input(dates, rest), '2027-01-10')!
      expect(c.current).toBe(streakStatus(input(dates, rest), '2027-01-10').days)
      expect(c.longest).toBeGreaterThanOrEqual(c.current)
      expect(c.recent.days).toBeLessThanOrEqual(c.recent.of)
    }
  }, 20_000)
})
