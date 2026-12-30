import { describe, expect, it } from 'vitest'
import { goalOffer, isKeeping, keepText } from '../goal'
import { bmi, targetCalories, tdee } from '../calc'
import { estimateExpenditure, estimateText } from '../expenditure'
import { weeklyReview } from '../review'
import { addDays, today } from '../storage'
import type { MealEntry, Profile, WeightEntry } from '../types'

const TODAY = '2026-12-30'
const p: Profile = { sex: 'male', age: 45, heightCm: 172, targetWeightKg: 68, activity: 'moderate', weeklyLossKg: 0.5 }
/** 新しい順の体重（1つ目が今日、2つ目が昨日…） */
const w = (...kgs: number[]): WeightEntry[] => kgs.map((weightKg, i) => ({ id: `w${i}`, date: addDays(TODAY, -i), weightKg }))
const kind = (kgs: number[], over: Partial<Profile> = {}) => goalOffer({ ...p, ...over }, w(...kgs), TODAY)?.kind ?? null

describe('目標体重に届いたあと（D-041）', () => {
  it('3日分の平均が目標に届いたら、体重を保つ目標をすすめる', () => {
    expect(goalOffer(p, w(67.8, 68.1, 68.0, 70), TODAY)).toEqual({
      kind: 'reached', from: targetCalories(p, 67.8), to: Math.round(tdee(p, 67.8)), canGoOn: true,
    })
    expect(kind([68, 68, 68, 70])).toBe('reached') // ちょうど目標
  })

  it('1日だけ軽い日では出さない', () => {
    expect(kind([67.5, 69, 69.2, 70])).toBeNull()
    expect(kind([67.5])).toBe('already') // 記録が全部、目標より軽い
    expect(goalOffer(p, [...w(67.5), { id: 'old', date: addDays(TODAY, -40), weightKg: 72 }], TODAY)).toBeNull()
    expect(goalOffer(p, [...w(67.5, 67.6), { id: 'old', date: addDays(TODAY, -40), weightKg: 72 }], TODAY)?.kind).toBe('reached')
  })

  it('同じ日の2件は1日分に数える。古い記録・先の日付は見ない', () => {
    const twice = [...w(67.5, 70, 70), { id: 'x', date: TODAY, weightKg: 67.5 }]
    expect(goalOffer(p, twice, TODAY)).toBeNull()
    expect(goalOffer(p, w(67, 67, 67).map((x) => ({ ...x, date: addDays(x.date, -28) })), TODAY)).toBeNull()
    expect(goalOffer(p, [...w(70), { id: 'f', date: addDays(TODAY, 1), weightKg: 60 }], TODAY)).toBeNull()
    expect(goalOffer(p, [], TODAY)).toBeNull()
  })

  it('記録がまばらで、いまは目標より重い人には出さない（確認役の指摘4）', () => {
    const at = (...list: [number, number][]) => list.map(([d, weightKg], i) => ({ id: `s${i}`, date: addDays(TODAY, -d), weightKg }))
    const woman: Profile = { sex: 'female', age: 30, heightCm: 160, targetWeightKg: 50, activity: 'moderate', weeklyLossKg: 0.5 }
    expect(goalOffer(woman, at([0, 51.5], [13, 49], [26, 49], [60, 60]), TODAY)).toBeNull()
    expect(goalOffer(woman, at([0, 50.4], [1, 49.7], [2, 49.8], [60, 60]), TODAY)?.kind).toBe('reached') // 日々の上下
    // 低体重の案内も、いまの体重が線から離れていたら出さない（BMI 18.5＝47.4 kg）
    expect(goalOffer({ ...woman, targetWeightKg: 45 }, at([0, 49], [13, 46], [26, 46], [60, 60]), TODAY)).toBeNull()
  })

  it('もう保つ設定・切り替えても目標が変わらない人には出さない', () => {
    expect(kind([67, 67, 67, 70], { weeklyLossKg: 0 })).toBeNull()
    const small: Profile = { sex: 'female', age: 80, heightCm: 145, targetWeightKg: 45, activity: 'low', weeklyLossKg: 0.25 }
    expect(targetCalories({ ...small, weeklyLossKg: 0 }, 44)).toBe(1200)
    expect(goalOffer(small, w(44, 44, 44, 47), TODAY)).toBeNull()
  })

  it('低体重の範囲に入ったら、目標に届いていなくても出し、もっと減らす案内はしない。18歳未満には BMI の線を使わない', () => {
    const thin = 18.4 * 1.72 ** 2
    expect(goalOffer({ ...p, targetWeightKg: 50 }, w(thin, thin, thin, 60), TODAY)).toMatchObject({ kind: 'thin', canGoOn: false })
    expect(kind([thin, thin, thin, 60], { targetWeightKg: 50, age: 17 })).toBeNull()
    // 標準体重より軽い目標に届いた人にも、もっと減らす案内はしない
    expect(goalOffer({ ...p, targetWeightKg: 60 }, w(60, 60, 60, 65), TODAY)).toMatchObject({ kind: 'reached', canGoOn: false })
  })

  it('総当たり：すすめるのは必ず増やす向きで、増える量は減量ペースの分まで', () => {
    let n = 0
    for (const sex of ['male', 'female'] as const)
      for (const age of [15, 30, 80])
        for (const heightCm of [140, 160, 185])
          for (const activity of ['low', 'moderate', 'high'] as const)
            for (const weeklyLossKg of [0.25, 0.5, 1])
              for (const adjust of [undefined, -200, 400])
                for (const b of [15, 18.4, 19, 21.9, 22.5, 30])
                  for (const gap of [-3, 0, 2]) {
                    const kg = b * (heightCm / 100) ** 2
                    const q: Profile = {
                      sex, age, heightCm, activity, weeklyLossKg, targetWeightKg: kg + gap,
                      ...(adjust && { targetAdjust: { kcal: adjust, date: '2026-12-01', activeEnergy: false } }),
                    }
                    const o = goalOffer(q, w(kg, kg, kg, kg + 5), TODAY)
                    if (!o) continue
                    n++
                    const what = JSON.stringify([q, kg, o])
                    expect(o.to, what).toBeGreaterThan(o.from)
                    expect(o.to - o.from, what).toBeLessThanOrEqual(Math.ceil((weeklyLossKg * 7200) / 7) + 1)
                    if (o.canGoOn) expect(bmi(kg, heightCm), what).toBeGreaterThan(22)
                  }
    expect(n).toBeGreaterThan(500)
  }, 20000)

  it('保つ設定の人の1行：減らすようにすすめるのは、大人で標準体重より重いときだけ', () => {
    const keep = { ...p, weeklyLossKg: 0 }
    expect(keepText(keep, 69)).toBe('👍 目標体重の近く（±2.0 kg）を保てています')
    expect(isKeeping(keep, 70.1)).toBe(false)
    expect(isKeeping(p, 68)).toBe(false)
    expect(keepText(keep, 72)).toContain('目標体重より 4.0 kg 多め')
    expect(keepText(keep, 72)).toContain('設定の「減量ペース」')
    expect(keepText({ ...keep, age: 16 }, 72)).not.toContain('減ら')
    expect(keepText({ ...keep, targetWeightKg: 58 }, 62)).toContain('減らさなくても大丈夫')
    expect(keepText(keep, 65)).toContain('1日の目標までは食べて大丈夫')
    expect(keepText({ ...keep, targetWeightKg: 54 }, 54)).not.toContain('👍')
    expect(keepText({ ...keep, targetWeightKg: 55 }, 55.2, 54.4)).toContain('低体重の範囲') // ならした値が遅れているとき
  })

  it('すすめている間は、ほかの案内も「いまのまま」「軽めに」と言わない', () => {
    const now = today()
    const days = Array.from({ length: 28 }, (_, i) => i + 1)
    const weights = days.map((n) => ({ id: `w${n}`, date: addDays(now, -n), weightKg: 67.9 + n * 0.02 + (n % 2 ? 0 : 0.1) })).reverse()
    // 今週だけ夕食が増えて、減量の目標を超えている
    const meals: MealEntry[] = days.flatMap((n) => [
      { id: `l${n}`, date: addDays(now, -n), type: 'lunch', name: '昼', kcal: 900 },
      { id: `d${n}`, date: addDays(now, -n), type: 'dinner', name: '夜', kcal: n <= 7 ? 1500 : 1100 },
    ])
    const input = { weights, meals, exercises: [], activity: {}, useActiveEnergy: false }
    expect(goalOffer(p, weights)?.kind).toBe('reached')
    const target = targetCalories(p, 67.92)
    expect(weeklyReview({ ...input, target }).next!.title).toContain('軽めに')
    const r = weeklyReview({ ...input, target, switchToKeep: true })
    expect(r.next).toMatchObject({ kind: 'keep', title: '体重を保つ目標に切り替えましょう' })
    expect(r.next!.todayHint).toBeUndefined()

    const e = estimateExpenditure({ ...input, profile: p })
    if (e?.kind !== 'ok') throw new Error(JSON.stringify(e))
    expect(e.reassure).toBe(false)
    expect(estimateText(e)).not.toContain('続けて大丈夫')
    if (e.proposal) expect(e.proposal.to).toBeGreaterThan(e.proposal.from)
  })
})
