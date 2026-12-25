import { describe, expect, it } from 'vitest'
import { foods, normalize, searchFoods } from '../foods'

describe('foods', () => {
  it('カタカナ・全角・大文字を正規化する', () => {
    expect(normalize('サラダ')).toBe('さらだ')
    expect(normalize('ＡＢＣ ｄｅｆ')).toBe('abcdef')
  })

  it('ひらがな・カタカナどちらでも見つかる', () => {
    expect(searchFoods('さら').map((f) => f.name)).toContain('ポテトサラダ')
    expect(searchFoods('サラ').map((f) => f.name)).toContain('ポテトサラダ')
  })

  it('名前の先頭一致を優先する', () => {
    const r = searchFoods('カレー')
    expect(r.length).toBeGreaterThan(0)
    expect(r[0].name.startsWith('カレー')).toBe(true)
  })

  it('空文字と件数上限', () => {
    expect(searchFoods('  ')).toEqual([])
    expect(searchFoods('の', 3).length).toBeLessThanOrEqual(3)
  })

  it('音声入力で出てくる漢字の書き方でも見つかる（D-023）', () => {
    expect(searchFoods('ご飯')[0].name).toBe('白ごはん')
    expect(searchFoods('みそ汁').map((f) => f.name)).toContain('味噌汁')
    expect(searchFoods('唐揚げ')[0].name).toBe('鶏の唐揚げ')
  })

  it('データに重複や不正な値がない', () => {
    const names = foods.map((f) => f.name)
    expect(new Set(names).size).toBe(names.length)
    for (const f of foods) {
      expect(f.kcal).toBeGreaterThanOrEqual(0) // お茶・水は 0
      expect(f.kcal).toBeLessThan(3000)
    }
  })
})
