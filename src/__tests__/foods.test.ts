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

  it('データに重複や不正な値がない', () => {
    const names = foods.map((f) => f.name)
    expect(new Set(names).size).toBe(names.length)
    for (const f of foods) {
      expect(f.kcal).toBeGreaterThan(0)
      expect(f.kcal).toBeLessThan(3000)
    }
  })
})
